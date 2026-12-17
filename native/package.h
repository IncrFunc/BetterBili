#pragma once

#include <cstddef>
#include <string>
#include <string_view>

#include "json.h"

namespace bb {

struct PackageInfo {
    Json manifest;
    std::string source;
    Json assets;
    std::string sha256;
};

// 解析并校验 .bplugin，核对包内摘要与宿主批准的固定摘要。
PackageInfo validate_package(std::string_view raw, std::string_view approved_sha256);

// 解析并校验通用配置对象。
Json normalize_config_json(std::string_view config_json, size_t limit = 8192);

// 按清单中的 settings 声明校验配置值。
void validate_config_for_manifest(const Json& manifest, const Json& config);

bool is_valid_slug(std::string_view value) noexcept;
bool is_reserved_slug(std::string_view value) noexcept;
bool is_valid_version(std::string_view value) noexcept;
bool is_valid_version_range(std::string_view value) noexcept;

}  // namespace bb
