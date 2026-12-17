#include "util.h"

#define WIN32_LEAN_AND_MEAN
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <bcrypt.h>

#include <array>
#include <atomic>
#include <cstdio>
#include <limits>
#include <stdexcept>
#include <system_error>

#ifndef WC_ERR_INVALID_CHARS
#define WC_ERR_INVALID_CHARS 0x00000080
#endif

namespace bb {
namespace {

bool decode_utf8(std::string_view text, size_t& pos, uint32_t& codepoint) {
    if (pos >= text.size()) return false;
    const unsigned char first = static_cast<unsigned char>(text[pos]);
    if (first < 0x80) {
        codepoint = first;
        ++pos;
        return true;
    }
    size_t extra = 0;
    uint32_t value = 0;
    uint32_t minimum = 0;
    if ((first & 0xE0) == 0xC0) {
        extra = 1;
        value = first & 0x1F;
        minimum = 0x80;
    } else if ((first & 0xF0) == 0xE0) {
        extra = 2;
        value = first & 0x0F;
        minimum = 0x800;
    } else if ((first & 0xF8) == 0xF0) {
        extra = 3;
        value = first & 0x07;
        minimum = 0x10000;
    } else {
        return false;
    }
    if (pos + extra >= text.size()) return false;
    for (size_t i = 1; i <= extra; ++i) {
        const unsigned char byte = static_cast<unsigned char>(text[pos + i]);
        if ((byte & 0xC0) != 0x80) return false;
        value = (value << 6) | (byte & 0x3F);
    }
    if (value < minimum || value > 0x10FFFF || (value >= 0xD800 && value <= 0xDFFF)) {
        return false;
    }
    pos += extra + 1;
    codepoint = value;
    return true;
}

bool is_js_whitespace(uint32_t value) {
    return value == 0x09 || value == 0x0A || value == 0x0B || value == 0x0C ||
           value == 0x0D || value == 0x20 || value == 0xA0 || value == 0x1680 ||
           (value >= 0x2000 && value <= 0x200A) || value == 0x2028 || value == 0x2029 ||
           value == 0x202F || value == 0x205F || value == 0x3000 || value == 0xFEFF;
}

bool is_ascii_space(char value) {
    return value == ' ' || value == '\t' || value == '\n' || value == '\r' ||
           value == '\f' || value == '\v';
}

std::wstring extended_path(const std::filesystem::path& path) {
    std::wstring text = path.wstring();
    for (wchar_t& ch : text) {
        if (ch == L'/') ch = L'\\';
    }
    if (text.rfind(L"\\\\?\\", 0) == 0) return text;
    const bool drive_absolute = text.size() >= 3 && text[1] == L':' && text[2] == L'\\';
    if (drive_absolute) return L"\\\\?\\" + text;
    if (text.rfind(L"\\\\", 0) == 0) return L"\\\\?\\UNC\\" + text.substr(2);
    return text;
}

std::string read_windows_error(DWORD code) {
    wchar_t* buffer = nullptr;
    const DWORD length = FormatMessageW(
        FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
        nullptr, code, 0, reinterpret_cast<wchar_t*>(&buffer), 0, nullptr);
    if (!length || !buffer) {
        return "Windows error " + std::to_string(static_cast<unsigned long>(code));
    }
    std::wstring message(buffer, length);
    LocalFree(buffer);
    while (!message.empty() &&
           (message.back() == L'\r' || message.back() == L'\n' || message.back() == L' ' ||
            message.back() == L'.')) {
        message.pop_back();
    }
    return wide_to_utf8(message);
}

}  // namespace

bool utf8_valid(std::string_view value) noexcept {
    size_t pos = 0;
    uint32_t codepoint = 0;
    while (pos < value.size()) {
        if (!decode_utf8(value, pos, codepoint)) return false;
    }
    return true;
}

size_t utf16_length(std::string_view value) noexcept {
    size_t pos = 0;
    size_t units = 0;
    uint32_t codepoint = 0;
    while (pos < value.size()) {
        const size_t before = pos;
        if (!decode_utf8(value, pos, codepoint)) {
            pos = before + 1;
            ++units;
        } else {
            units += codepoint > 0xFFFF ? 2 : 1;
        }
    }
    return units;
}

bool utf8_is_blank(std::string_view value) noexcept {
    size_t pos = 0;
    uint32_t codepoint = 0;
    while (pos < value.size()) {
        if (!decode_utf8(value, pos, codepoint)) return false;
        if (!is_js_whitespace(codepoint)) return false;
    }
    return true;
}

std::string utf8_truncate(std::string_view value, size_t utf16_units) {
    std::string out;
    size_t pos = 0;
    size_t units = 0;
    uint32_t codepoint = 0;
    while (pos < value.size()) {
        const size_t before = pos;
        if (!decode_utf8(value, pos, codepoint)) break;
        const size_t add = codepoint > 0xFFFF ? 2 : 1;
        if (units + add > utf16_units) break;
        out.append(value.substr(before, pos - before));
        units += add;
    }
    return out;
}

std::wstring utf8_to_wide(std::string_view value) {
    if (value.empty()) return {};
    if (value.size() > static_cast<size_t>(std::numeric_limits<int>::max())) {
        throw std::runtime_error("文本过长");
    }
    const int size = static_cast<int>(value.size());
    const int needed = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), size, nullptr, 0);
    if (needed <= 0) throw std::runtime_error("文本不是有效 UTF-8");
    std::wstring out(static_cast<size_t>(needed), L'\0');
    if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), size, out.data(), needed) <= 0) {
        throw std::runtime_error("UTF-8 转宽字符失败");
    }
    return out;
}

std::string wide_to_utf8(std::wstring_view value) {
    if (value.empty()) return {};
    if (value.size() > static_cast<size_t>(std::numeric_limits<int>::max())) {
        throw std::runtime_error("文本过长");
    }
    const int size = static_cast<int>(value.size());
    const int needed = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), size,
                                           nullptr, 0, nullptr, nullptr);
    if (needed <= 0) throw std::runtime_error("宽字符转 UTF-8 失败");
    std::string out(static_cast<size_t>(needed), '\0');
    if (WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), size,
                            out.data(), needed, nullptr, nullptr) <= 0) {
        throw std::runtime_error("宽字符转 UTF-8 失败");
    }
    return out;
}

std::filesystem::path path_from_utf8(std::string_view value) {
    return std::filesystem::path(utf8_to_wide(value));
}

std::string ascii_lower(std::string_view value) {
    std::string out(value);
    for (char& ch : out) {
        if (ch >= 'A' && ch <= 'Z') ch = static_cast<char>(ch - 'A' + 'a');
    }
    return out;
}

std::string trim_ascii(std::string_view value) {
    size_t begin = 0;
    size_t end = value.size();
    while (begin < end && is_ascii_space(value[begin])) ++begin;
    while (end > begin && is_ascii_space(value[end - 1])) --end;
    return std::string(value.substr(begin, end - begin));
}

bool is_sha256_hex(std::string_view value) noexcept {
    if (value.size() != 64) return false;
    for (const char ch : value) {
        const bool digit = ch >= '0' && ch <= '9';
        const bool lower = ch >= 'a' && ch <= 'f';
        const bool upper = ch >= 'A' && ch <= 'F';
        if (!digit && !lower && !upper) return false;
    }
    return true;
}

std::vector<uint8_t> sha256_bytes(std::string_view value) {
    if (value.size() > static_cast<size_t>(std::numeric_limits<ULONG>::max())) {
        throw std::runtime_error("输入超过 SHA-256 长度限制");
    }
    BCRYPT_ALG_HANDLE algorithm = nullptr;
    NTSTATUS status = BCryptOpenAlgorithmProvider(&algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, 0);
    if (status < 0 || !algorithm) throw std::runtime_error("SHA-256 初始化失败");
    std::array<uint8_t, 32> digest{};
    uint8_t empty = 0;
    PUCHAR input = value.empty()
                       ? &empty
                       : reinterpret_cast<PUCHAR>(const_cast<char*>(value.data()));
    status = BCryptHash(algorithm, nullptr, 0, input, static_cast<ULONG>(value.size()),
                        digest.data(), static_cast<ULONG>(digest.size()));
    BCryptCloseAlgorithmProvider(algorithm, 0);
    if (status < 0) throw std::runtime_error("SHA-256 计算失败");
    return std::vector<uint8_t>(digest.begin(), digest.end());
}

std::string sha256_hex(std::string_view value) {
    static constexpr char kHex[] = "0123456789abcdef";
    const auto bytes = sha256_bytes(value);
    std::string out(bytes.size() * 2, '\0');
    for (size_t i = 0; i < bytes.size(); ++i) {
        out[i * 2] = kHex[(bytes[i] >> 4) & 0x0F];
        out[i * 2 + 1] = kHex[bytes[i] & 0x0F];
    }
    return out;
}

bool path_is_directory_no_link(const std::filesystem::path& path, bool& exists) {
    exists = false;
    const std::wstring native = extended_path(path);
    const DWORD attributes = GetFileAttributesW(native.c_str());
    if (attributes == INVALID_FILE_ATTRIBUTES) return false;
    exists = true;
    if ((attributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0) return false;
    return (attributes & FILE_ATTRIBUTE_DIRECTORY) != 0;
}

bool path_is_regular_file_no_link(const std::filesystem::path& path, bool& exists) {
    exists = false;
    const std::wstring native = extended_path(path);
    const DWORD attributes = GetFileAttributesW(native.c_str());
    if (attributes == INVALID_FILE_ATTRIBUTES) return false;
    exists = true;
    if ((attributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0) return false;
    if ((attributes & FILE_ATTRIBUTE_DIRECTORY) != 0) return false;
    if ((attributes & FILE_ATTRIBUTE_DEVICE) != 0) return false;
    return true;
}

bool ensure_directory(const std::filesystem::path& path, std::string& error) {
    error.clear();
    std::error_code code;
    std::filesystem::create_directories(path, code);
    if (code) {
        error = "无法创建目录: " + code.message();
        return false;
    }
    bool exists = false;
    if (!path_is_directory_no_link(path, exists)) {
        error = exists ? "目录包含链接或不是目录" : "目录不可用";
        return false;
    }
    return true;
}

bool read_file_limited(const std::filesystem::path& path,
                       size_t limit,
                       std::string& output,
                       std::string& error) {
    output.clear();
    error.clear();
    const std::wstring native = extended_path(path);
    HANDLE handle = CreateFileW(native.c_str(), GENERIC_READ,
                                FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                                nullptr, OPEN_EXISTING,
                                FILE_ATTRIBUTE_NORMAL | FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
    if (handle == INVALID_HANDLE_VALUE) {
        error = read_windows_error(GetLastError());
        return false;
    }
    BY_HANDLE_FILE_INFORMATION info{};
    if (!GetFileInformationByHandle(handle, &info)) {
        const DWORD code = GetLastError();
        CloseHandle(handle);
        error = read_windows_error(code);
        return false;
    }
    if ((info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0 ||
        (info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0 ||
        (info.dwFileAttributes & FILE_ATTRIBUTE_DEVICE) != 0) {
        CloseHandle(handle);
        error = "仅支持普通文件，文件超长或为链接";
        return false;
    }
    LARGE_INTEGER size{};
    if (!GetFileSizeEx(handle, &size) || size.QuadPart < 0 ||
        static_cast<unsigned long long>(size.QuadPart) > limit) {
        CloseHandle(handle);
        error = "文件超长或不可读取";
        return false;
    }
    output.reserve(static_cast<size_t>(size.QuadPart));
    std::array<char, 65536> buffer{};
    for (;;) {
        DWORD read = 0;
        if (!ReadFile(handle, buffer.data(), static_cast<DWORD>(buffer.size()), &read, nullptr)) {
            const DWORD code = GetLastError();
            CloseHandle(handle);
            output.clear();
            error = read_windows_error(code);
            return false;
        }
        if (read == 0) break;
        if (output.size() + read > limit) {
            CloseHandle(handle);
            output.clear();
            error = "文件超长";
            return false;
        }
        output.append(buffer.data(), read);
    }
    CloseHandle(handle);
    return true;
}

bool write_file_atomic(const std::filesystem::path& path,
                       std::string_view content,
                       std::string& error) {
    error.clear();
    bool exists = false;
    const bool regular = path_is_regular_file_no_link(path, exists);
    if (exists && !regular) {
        error = "目标包含链接或不是普通文件";
        return false;
    }
    const std::filesystem::path parent = path.parent_path();
    if (!parent.empty() && !ensure_directory(parent, error)) return false;

    static std::atomic<unsigned long> counter{0};
    std::filesystem::path temp;
    HANDLE handle = INVALID_HANDLE_VALUE;
    for (int attempt = 0; attempt < 128 && handle == INVALID_HANDLE_VALUE; ++attempt) {
        const unsigned long serial = counter.fetch_add(1, std::memory_order_relaxed);
        const std::wstring name = path.filename().wstring() + L"." +
                                  std::to_wstring(GetCurrentProcessId()) + L"." +
                                  std::to_wstring(GetTickCount64()) + L"." +
                                  std::to_wstring(serial) + L".tmp";
        temp = parent.empty() ? std::filesystem::path(name) : parent / name;
        handle = CreateFileW(extended_path(temp).c_str(), GENERIC_WRITE, 0, nullptr,
                             CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (handle == INVALID_HANDLE_VALUE) {
            const DWORD code = GetLastError();
            if (code != ERROR_FILE_EXISTS && code != ERROR_ALREADY_EXISTS) {
                error = read_windows_error(code);
                return false;
            }
        }
    }
    if (handle == INVALID_HANDLE_VALUE) {
        error = "无法创建临时文件";
        return false;
    }

    size_t offset = 0;
    bool ok = true;
    while (offset < content.size()) {
        const size_t remaining = content.size() - offset;
        const DWORD chunk = static_cast<DWORD>(remaining > 1048576 ? 1048576 : remaining);
        DWORD written = 0;
        if (!WriteFile(handle, content.data() + offset, chunk, &written, nullptr) || written != chunk) {
            error = read_windows_error(GetLastError());
            ok = false;
            break;
        }
        offset += written;
    }
    if (ok && !FlushFileBuffers(handle)) {
        error = read_windows_error(GetLastError());
        ok = false;
    }
    CloseHandle(handle);
    if (!ok) {
        DeleteFileW(extended_path(temp).c_str());
        return false;
    }
    if (!MoveFileExW(extended_path(temp).c_str(), extended_path(path).c_str(),
                     MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        error = read_windows_error(GetLastError());
        DeleteFileW(extended_path(temp).c_str());
        return false;
    }
    return true;
}

std::string local_time_hms() {
    SYSTEMTIME time{};
    GetLocalTime(&time);
    char buffer[16] = {};
    std::snprintf(buffer, sizeof(buffer), "%02u:%02u:%02u",
                  static_cast<unsigned>(time.wHour), static_cast<unsigned>(time.wMinute),
                  static_cast<unsigned>(time.wSecond));
    return buffer;
}

std::string sanitize_log_message(std::string_view value, size_t max_utf16) {
    std::string out;
    size_t pos = 0;
    uint32_t codepoint = 0;
    while (pos < value.size()) {
        const size_t before = pos;
        if (!decode_utf8(value, pos, codepoint)) {
            ++pos;
            out.push_back('?');
            continue;
        }
        if (codepoint < 0x20 || codepoint == 0x7F || codepoint == 0x2028 || codepoint == 0x2029) {
            continue;
        }
        out.append(value.substr(before, pos - before));
    }
    return utf8_truncate(out, max_utf16);
}

std::string windows_error_message(uint32_t code) {
    return read_windows_error(static_cast<DWORD>(code));
}

}  // namespace bb
