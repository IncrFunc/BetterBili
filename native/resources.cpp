#include "resources.h"

#include <array>
#include <exception>
#include <stdexcept>
#include <unordered_map>

#include "json.h"
#include "util.h"

namespace bb {
namespace {

struct GeneratedResource {
    const char* name;
    size_t size;
    const char* sha256;
    const char* base64;
};

#include "build-deps/resources.inc"

unsigned base64_value(char ch) {
    if (ch >= 'A' && ch <= 'Z') return static_cast<unsigned>(ch - 'A');
    if (ch >= 'a' && ch <= 'z') return static_cast<unsigned>(ch - 'a' + 26);
    if (ch >= '0' && ch <= '9') return static_cast<unsigned>(ch - '0' + 52);
    if (ch == '+') return 62;
    if (ch == '/') return 63;
    return 64;
}

std::vector<uint8_t> decode_base64(std::string_view text, size_t expected) {
    std::vector<uint8_t> out;
    out.reserve(expected);
    unsigned buffer = 0;
    int bits = 0;
    for (const char ch : text) {
        if (ch == '=') break;
        const unsigned value = base64_value(ch);
        if (value >= 64) continue;
        buffer = (buffer << 6) | value;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push_back(static_cast<uint8_t>((buffer >> bits) & 0xFF));
        }
    }
    if (out.size() != expected) throw std::runtime_error("内嵌资源损坏");
    return out;
}

const std::unordered_map<std::string, std::vector<uint8_t>>& cache() {
    static const std::unordered_map<std::string, std::vector<uint8_t>> values = [] {
        std::unordered_map<std::string, std::vector<uint8_t>> map;
        for (const GeneratedResource& resource : kGeneratedResources) {
            map.emplace(resource.name, decode_base64(resource.base64, resource.size));
        }
        return map;
    }();
    return values;
}

}  // namespace

bool has_resource(std::string_view name) noexcept {
    const auto& values = cache();
    return values.find(std::string(name)) != values.end();
}

std::string_view resource_bytes_view(std::string_view name) {
    const auto& values = cache();
    const auto found = values.find(std::string(name));
    if (found == values.end()) return {};
    const auto& bytes = found->second;
    return std::string_view(reinterpret_cast<const char*>(bytes.data()), bytes.size());
}

std::string resource_text(std::string_view name) {
    const std::string_view bytes = resource_bytes_view(name);
    return std::string(bytes);
}

std::string resource_base64(std::string_view name) {
    for (const GeneratedResource& resource : kGeneratedResources) {
        if (name == resource.name) return resource.base64;
    }
    return {};
}

std::vector<std::string> resource_names() {
    std::vector<std::string> names;
    names.reserve(std::size(kGeneratedResources));
    for (const GeneratedResource& resource : kGeneratedResources) {
        names.emplace_back(resource.name);
    }
    return names;
}

std::vector<ResourceInfo> resource_infos() {
    std::vector<ResourceInfo> infos;
    infos.reserve(std::size(kGeneratedResources));
    for (const GeneratedResource& resource : kGeneratedResources) {
        ResourceInfo info;
        info.name = resource.name;
        info.size = resource.size;
        info.sha256 = resource.sha256;
        infos.push_back(std::move(info));
    }
    return infos;
}

std::string resource_manifest_json() {
    Json array = Json::array();
    for (const GeneratedResource& resource : kGeneratedResources) {
        Json item = Json::object();
        item.set("name", Json(resource.name));
        item.set("size", Json(static_cast<double>(resource.size)));
        item.set("sha256", Json(resource.sha256));
        array.push(std::move(item));
    }
    return array.dump(-1);
}

bool verify_resources(std::string& error) {
    error.clear();
    try {
        const auto& values = cache();
        if (values.size() != std::size(kGeneratedResources)) {
            error = "内嵌资源数量与清单不一致";
            return false;
        }
        for (const GeneratedResource& resource : kGeneratedResources) {
            const auto found = values.find(resource.name);
            if (found == values.end()) {
                error = std::string("缺少内嵌资源: ") + resource.name;
                return false;
            }
            if (found->second.size() != resource.size) {
                error = std::string("内嵌资源大小不一致: ") + resource.name;
                return false;
            }
            const std::string_view bytes(reinterpret_cast<const char*>(found->second.data()),
                                         found->second.size());
            if (sha256_hex(bytes) != resource.sha256) {
                error = std::string("内嵌资源哈希不一致: ") + resource.name;
                return false;
            }
        }
    } catch (const std::exception& failure) {
        error = failure.what();
        return false;
    }
    return true;
}

const char* market_html_cstr() {
    static const std::string html = resource_text("market.html");
    return html.c_str();
}

}  // namespace bb
