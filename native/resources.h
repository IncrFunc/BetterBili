#pragma once

#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

namespace bb {

struct ResourceInfo {
    std::string name;
    size_t size = 0;
    std::string sha256;
};

bool has_resource(std::string_view name) noexcept;
std::string_view resource_bytes_view(std::string_view name);
std::string resource_text(std::string_view name);
std::string resource_base64(std::string_view name);
std::vector<std::string> resource_names();
std::vector<ResourceInfo> resource_infos();
std::string resource_manifest_json();
bool verify_resources(std::string& error);
const char* market_html_cstr();

}  // namespace bb
