#include <windows.h>
#include <bcrypt.h>
#include <shellapi.h>
#include <tlhelp32.h>

#include <algorithm>
#include <cstdint>
#include <cwctype>
#include <filesystem>
#include <string>
#include <string_view>
#include <vector>

namespace {

struct Options {
    std::wstring target;
    std::wstring staged;
    std::wstring host;
    std::wstring ack;
    std::wstring status;
    std::wstring originalSha;
    std::wstring expectedSha;
    std::wstring version;
    std::wstring token;
    DWORD timeoutMs = 30000;
    DWORD stableMs = 2000;
};

struct Child {
    HANDLE process = nullptr;
    HANDLE thread = nullptr;
    HANDLE job = nullptr;
    bool inJob = false;
    void close() {
        if (thread) CloseHandle(thread);
        if (process) CloseHandle(process);
        if (job) CloseHandle(job);
        thread = process = job = nullptr;
        inJob = false;
    }
};

std::wstring normalize(std::wstring value) {
    std::replace(value.begin(), value.end(), L'/', L'\\');
    return value;
}

bool is_hex(std::wstring_view value, size_t length) {
    if (value.size() != length) return false;
    return std::all_of(value.begin(), value.end(), [](wchar_t ch) {
        return (ch >= L'0' && ch <= L'9') || (ch >= L'a' && ch <= L'f') || (ch >= L'A' && ch <= L'F');
    });
}

bool is_version(std::wstring_view value) {
    if (value.empty() || value.size() > 24) return false;
    int dots = 0;
    bool digit = false;
    for (wchar_t ch : value) {
        if (ch == L'.') {
            if (!digit || ++dots > 2) return false;
            digit = false;
        } else if (ch >= L'0' && ch <= L'9') {
            digit = true;
        } else {
            return false;
        }
    }
    return digit && dots == 2;
}

std::string utf8(const std::wstring& value) {
    if (value.empty()) return {};
    const int length = WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), nullptr, 0, nullptr, nullptr);
    if (length <= 0) return {};
    std::string result(static_cast<size_t>(length), '\0');
    WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), result.data(), length, nullptr, nullptr);
    return result;
}

std::wstring lower(std::wstring value) {
    for (wchar_t& ch : value) ch = static_cast<wchar_t>(std::towlower(ch));
    return value;
}

std::string json_string(std::string_view value) {
    std::string out = "\"";
    for (unsigned char ch : value) {
        if (ch == '"' || ch == '\\') {
            out.push_back('\\');
            out.push_back(static_cast<char>(ch));
        } else if (ch >= 0x20 && ch != 0x7f) {
            out.push_back(static_cast<char>(ch));
        }
    }
    out.push_back('"');
    return out;
}

bool write_file(const std::wstring& path, std::string_view content) {
    const std::wstring temp = path + L'.' + std::to_wstring(GetCurrentProcessId()) + L".tmp";
    HANDLE file = CreateFileW(temp.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS,
                              FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return false;
    DWORD written = 0;
    const bool ok = WriteFile(file, content.data(), static_cast<DWORD>(content.size()), &written, nullptr) &&
                    written == content.size() && FlushFileBuffers(file);
    CloseHandle(file);
    if (!ok) {
        DeleteFileW(temp.c_str());
        return false;
    }
    if (!MoveFileExW(temp.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        DeleteFileW(temp.c_str());
        return false;
    }
    return true;
}

void report(const Options& options, std::string_view status, std::string_view message) {
    const std::string body = "{\"status\":" + json_string(status) +
        ",\"version\":" + json_string(utf8(options.version)) +
        ",\"token\":" + json_string(utf8(options.token)) +
        ",\"message\":" + json_string(message) + "}\n";
    write_file(options.status, body);
}

bool read_small(const std::wstring& path, std::string& out) {
    HANDLE file = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                              nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER size{};
    if (!GetFileSizeEx(file, &size) || size.QuadPart <= 0 || size.QuadPart > 16384) {
        CloseHandle(file);
        return false;
    }
    out.resize(static_cast<size_t>(size.QuadPart));
    DWORD read = 0;
    const bool ok = ReadFile(file, out.data(), static_cast<DWORD>(out.size()), &read, nullptr) && read == out.size();
    CloseHandle(file);
    return ok;
}

bool sha256_file(const std::wstring& path, std::wstring& hex) {
    BCRYPT_ALG_HANDLE algorithm = nullptr;
    BCRYPT_HASH_HANDLE hash = nullptr;
    std::vector<UCHAR> object;
    HANDLE file = INVALID_HANDLE_VALUE;
    bool ok = false;
    if (BCryptOpenAlgorithmProvider(&algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, 0) < 0) goto cleanup;
    {
        DWORD objectLength = 0, cbData = 0, hashLength = 0;
        if (BCryptGetProperty(algorithm, BCRYPT_OBJECT_LENGTH, reinterpret_cast<PUCHAR>(&objectLength), sizeof(objectLength), &cbData, 0) < 0) goto cleanup;
        if (BCryptGetProperty(algorithm, BCRYPT_HASH_LENGTH, reinterpret_cast<PUCHAR>(&hashLength), sizeof(hashLength), &cbData, 0) < 0) goto cleanup;
        object.resize(objectLength);
        if (BCryptCreateHash(algorithm, &hash, object.data(), objectLength, nullptr, 0, 0) < 0) goto cleanup;
        file = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                           nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (file == INVALID_HANDLE_VALUE) goto cleanup;
        std::vector<UCHAR> buffer(64 * 1024);
        DWORD read = 0;
        do {
            if (!ReadFile(file, buffer.data(), static_cast<DWORD>(buffer.size()), &read, nullptr)) goto cleanup;
            if (read && BCryptHashData(hash, buffer.data(), read, 0) < 0) goto cleanup;
        } while (read);
        std::vector<UCHAR> digest(hashLength);
        if (BCryptFinishHash(hash, digest.data(), hashLength, 0) < 0) goto cleanup;
        static constexpr wchar_t digits[] = L"0123456789abcdef";
        hex.resize(static_cast<size_t>(hashLength) * 2);
        for (size_t index = 0; index < digest.size(); ++index) {
            hex[index * 2] = digits[digest[index] >> 4];
            hex[index * 2 + 1] = digits[digest[index] & 0xf];
        }
        ok = true;
    }
cleanup:
    if (file != INVALID_HANDLE_VALUE) CloseHandle(file);
    if (hash) BCryptDestroyHash(hash);
    if (algorithm) BCryptCloseAlgorithmProvider(algorithm, 0);
    return ok;
}

bool hash_matches(const std::wstring& path, const std::wstring& expected) {
    std::wstring actual;
    return sha256_file(path, actual) && lower(actual) == lower(expected);
}

bool wait_unlocked(const std::wstring& path, DWORD timeoutMs) {
    const ULONGLONG deadline = GetTickCount64() + timeoutMs;
    do {
        HANDLE file = CreateFileW(path.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING,
                                  FILE_ATTRIBUTE_NORMAL, nullptr);
        if (file != INVALID_HANDLE_VALUE) {
            CloseHandle(file);
            return true;
        }
        if (GetLastError() == ERROR_FILE_NOT_FOUND) return false;
        Sleep(150);
    } while (GetTickCount64() < deadline);
    return false;
}

std::wstring directory_of(const std::wstring& path) {
    return std::filesystem::path(path).parent_path().wstring();
}

bool launch_host(const Options& options, bool update, Child& child) {
    if (update) {
        if (!SetEnvironmentVariableW(L"BETTERBILI_UPDATE_TOKEN", options.token.c_str()) ||
            !SetEnvironmentVariableW(L"BETTERBILI_UPDATE_ACK", options.ack.c_str()) ||
            !SetEnvironmentVariableW(L"BETTERBILI_UPDATE_VERSION", options.version.c_str())) return false;
    } else {
        SetEnvironmentVariableW(L"BETTERBILI_UPDATE_TOKEN", nullptr);
        SetEnvironmentVariableW(L"BETTERBILI_UPDATE_ACK", nullptr);
        SetEnvironmentVariableW(L"BETTERBILI_UPDATE_VERSION", nullptr);
    }
    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION process{};
    std::wstring command = L"\"" + options.host + L"\"";
    const std::wstring cwd = directory_of(options.host);
    if (!CreateProcessW(options.host.c_str(), command.data(), nullptr, nullptr, FALSE,
                        CREATE_UNICODE_ENVIRONMENT | CREATE_SUSPENDED, nullptr, cwd.c_str(), &startup, &process)) return false;
    child.process = process.hProcess;
    child.thread = process.hThread;
    child.job = CreateJobObjectW(nullptr, nullptr);
    if (child.job && AssignProcessToJobObject(child.job, child.process)) child.inJob = true;
    if (ResumeThread(child.thread) == static_cast<DWORD>(-1)) {
        TerminateProcess(child.process, 1);
        child.close();
        return false;
    }
    return true;
}

bool has_ack(const Options& options) {
    std::string body;
    if (!read_small(options.ack, body)) return false;
    const std::string token = "\"token\":\"" + utf8(options.token) + "\"";
    const std::string version = "\"version\":\"" + utf8(options.version) + "\"";
    return body.find(token) != std::string::npos && body.find(version) != std::string::npos;
}

bool wait_healthy(const Options& options, Child& child) {
    const ULONGLONG deadline = GetTickCount64() + options.timeoutMs;
    bool acknowledged = false;
    while (GetTickCount64() < deadline) {
        if (has_ack(options)) {
            acknowledged = true;
            break;
        }
        if (WaitForSingleObject(child.process, 0) == WAIT_OBJECT_0) break;
        Sleep(100);
    }
    if (!acknowledged) return false;
    const ULONGLONG stableUntil = GetTickCount64() + options.stableMs;
    while (GetTickCount64() < stableUntil) {
        if (WaitForSingleObject(child.process, 0) == WAIT_OBJECT_0) return false;
        Sleep(100);
    }
    return true;
}

void stop_child(Child& child) {
    if (child.process) {
        const DWORD rootPid = GetProcessId(child.process);
        if (child.inJob && child.job) TerminateJobObject(child.job, 1);
        else TerminateProcess(child.process, 1);
        if (rootPid) {
            std::vector<DWORD> targets{rootPid};
            for (int round = 0; round < 4; ++round) {
                HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
                if (snapshot == INVALID_HANDLE_VALUE) break;
                PROCESSENTRY32W entry{};
                entry.dwSize = sizeof(entry);
                bool added = false;
                if (Process32FirstW(snapshot, &entry)) {
                    do {
                        if (std::find(targets.begin(), targets.end(), entry.th32ParentProcessID) != targets.end() &&
                            std::find(targets.begin(), targets.end(), entry.th32ProcessID) == targets.end()) {
                            targets.push_back(entry.th32ProcessID);
                            added = true;
                        }
                    } while (Process32NextW(snapshot, &entry));
                }
                CloseHandle(snapshot);
                if (!added) break;
            }
            for (auto index = targets.size(); index > 1; --index) {
                HANDLE process = OpenProcess(PROCESS_TERMINATE, FALSE, targets[index - 1]);
                if (process) {
                    TerminateProcess(process, 1);
                    CloseHandle(process);
                }
            }
        }
        WaitForSingleObject(child.process, 5000);
    }
    child.close();
}

bool replace_file(const std::wstring& target, const std::wstring& replacement, const std::wstring& backup) {
    return ReplaceFileW(target.c_str(), replacement.c_str(), backup.empty() ? nullptr : backup.c_str(),
                        REPLACEFILE_WRITE_THROUGH, nullptr, nullptr);
}

bool parse_args(int argc, wchar_t** argv, Options& options) {
    auto value = [&](int& index) -> const wchar_t* {
        return index + 1 < argc ? argv[++index] : nullptr;
    };
    for (int index = 1; index < argc; ++index) {
        const std::wstring_view key(argv[index]);
        const wchar_t* next = nullptr;
        if (key == L"--target") { next = value(index); if (next) options.target = normalize(next); }
        else if (key == L"--staged") { next = value(index); if (next) options.staged = normalize(next); }
        else if (key == L"--host") { next = value(index); if (next) options.host = normalize(next); }
        else if (key == L"--ack") { next = value(index); if (next) options.ack = normalize(next); }
        else if (key == L"--status") { next = value(index); if (next) options.status = normalize(next); }
        else if (key == L"--original-sha") { next = value(index); if (next) options.originalSha = next; }
        else if (key == L"--sha256") { next = value(index); if (next) options.expectedSha = next; }
        else if (key == L"--version") { next = value(index); if (next) options.version = next; }
        else if (key == L"--token") { next = value(index); if (next) options.token = next; }
        else if (key == L"--timeout-ms") { next = value(index); if (next) options.timeoutMs = static_cast<DWORD>(_wtoi(next)); }
        else if (key == L"--stable-ms") { next = value(index); if (next) options.stableMs = static_cast<DWORD>(_wtoi(next)); }
        else return false;
        if (!next) return false;
    }
    if (options.target.empty() || options.staged.empty() || options.host.empty() || options.ack.empty() || options.status.empty()) return false;
    const std::filesystem::path target(options.target);
    if (target.filename() != L"BetterBili.Core.dll") return false;
    return is_hex(options.originalSha, 64) && is_hex(options.expectedSha, 64) && is_hex(options.token, 32) &&
           is_version(options.version) && options.timeoutMs >= 100 && options.timeoutMs <= 120000 && options.stableMs <= 30000;
}

}  // namespace

int wmain(int argc, wchar_t** argv) {
    Options options;
    if (!parse_args(argc, argv, options)) return 64;
    const std::wstring backup = options.target + L".rollback." + options.token + L".bak";
    DeleteFileW(backup.c_str());
    DeleteFileW(options.ack.c_str());
    report(options, "waiting", "waiting-for-client");
    if (!wait_unlocked(options.target, 30000)) {
        report(options, "failed", "client-still-running");
        return 1;
    }
    if (!hash_matches(options.staged, options.expectedSha)) {
        DeleteFileW(options.staged.c_str());
        Child oldClient;
        launch_host(options, false, oldClient);
        oldClient.close();
        report(options, "failed", "download-hash-mismatch");
        return 1;
    }
    if (!hash_matches(options.target, options.originalSha)) {
        Child oldClient;
        launch_host(options, false, oldClient);
        oldClient.close();
        report(options, "failed", "installed-file-changed");
        return 1;
    }
    report(options, "installing", "replacing-core");
    if (!replace_file(options.target, options.staged, backup)) {
        Child oldClient;
        launch_host(options, false, oldClient);
        oldClient.close();
        report(options, "failed", "replace-failed");
        return 1;
    }
    Child updated;
    bool success = hash_matches(options.target, options.expectedSha) && launch_host(options, true, updated) && wait_healthy(options, updated);
    if (success) {
        DeleteFileW(options.ack.c_str());
        DeleteFileW(backup.c_str());
        updated.close();
        report(options, "success", "update-confirmed");
        return 0;
    }
    stop_child(updated);
    wait_unlocked(options.target, 10000);
    if (!replace_file(options.target, backup, L"") || !hash_matches(options.target, options.originalSha)) {
        report(options, "rollback-failed", "manual-recovery-required");
        return 3;
    }
    Child restored;
    const bool restarted = launch_host(options, false, restored);
    restored.close();
    report(options, "rolled-back", restarted ? "restored-and-restarted" : "restored-restart-failed");
    return 2;
}
