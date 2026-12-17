#pragma once

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <string>
#include <string_view>
#include <vector>

namespace bb {

// 严格校验 UTF-8，不接受孤立代理项、过长编码或截断序列。
bool utf8_valid(std::string_view value) noexcept;

// 仅在字符串已通过 utf8_valid 校验后调用。
size_t utf16_length(std::string_view value) noexcept;
bool utf8_is_blank(std::string_view value) noexcept;
std::string utf8_truncate(std::string_view value, size_t utf16_units);

std::wstring utf8_to_wide(std::string_view value);
std::string wide_to_utf8(std::wstring_view value);
std::filesystem::path path_from_utf8(std::string_view value);

std::string ascii_lower(std::string_view value);
std::string trim_ascii(std::string_view value);
bool is_sha256_hex(std::string_view value) noexcept;

std::vector<uint8_t> sha256_bytes(std::string_view value);
std::string sha256_hex(std::string_view value);

bool path_is_directory_no_link(const std::filesystem::path& path, bool& exists);
bool path_is_regular_file_no_link(const std::filesystem::path& path, bool& exists);
bool ensure_directory(const std::filesystem::path& path, std::string& error);
bool read_file_limited(const std::filesystem::path& path,
                       size_t limit,
                       std::string& output,
                       std::string& error);
bool write_file_atomic(const std::filesystem::path& path,
                       std::string_view content,
                       std::string& error);

std::string local_time_hms();
std::string sanitize_log_message(std::string_view value, size_t max_utf16 = 240);
std::string windows_error_message(uint32_t code);

}  // namespace bb
