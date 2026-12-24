#include <windows.h>

#include <string>

namespace {

std::wstring env(const wchar_t* name) {
    wchar_t buffer[32768]{};
    const DWORD length = GetEnvironmentVariableW(name, buffer, 32768);
    return length && length < 32768 ? std::wstring(buffer, length) : std::wstring();
}

void append(const std::wstring& path, const std::string& text) {
    if (path.empty()) return;
    HANDLE file = CreateFileW(path.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                              OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return;
    DWORD written = 0;
    WriteFile(file, text.data(), static_cast<DWORD>(text.size()), &written, nullptr);
    CloseHandle(file);
}

}  // namespace

int wmain() {
    const std::wstring token = env(L"BETTERBILI_UPDATE_TOKEN");
    const std::wstring ack = env(L"BETTERBILI_UPDATE_ACK");
    const std::wstring version = env(L"BETTERBILI_UPDATE_VERSION");
    const std::wstring mode = env(L"FIXTURE_MODE");
    const std::wstring marker = env(L"FIXTURE_MARKER");
    if (!token.empty()) {
        append(marker, "new\n");
        if (mode == L"crash") {
            Sleep(300);
            return 7;
        }
        const std::string body = "{\"token\":\"" + std::string(token.begin(), token.end()) +
            "\",\"version\":\"" + std::string(version.begin(), version.end()) + "\",\"pid\":" +
            std::to_string(GetCurrentProcessId()) + "}\n";
        HANDLE file = CreateFileW(ack.c_str(), GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                                  CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (file != INVALID_HANDLE_VALUE) {
            DWORD written = 0;
            WriteFile(file, body.data(), static_cast<DWORD>(body.size()), &written, nullptr);
            FlushFileBuffers(file);
            CloseHandle(file);
        }
        Sleep(1800);
        return 0;
    }
    append(marker, "old\n");
    Sleep(1000);
    return 0;
}
