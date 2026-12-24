#include "package.h"

#include <algorithm>
#include <cmath>
#include <optional>
#include <set>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "util.h"

namespace bb {
namespace {

constexpr size_t kMaxPackageBytes = 8388608;
constexpr size_t kMaxSourceBytes = 131072;
constexpr size_t kMaxConfigBytes = 8192;
constexpr size_t kMaxAssets = 64;
constexpr size_t kMaxAssetBytes = 5242880;
constexpr size_t kMaxSingleAssetBytes = 2097152;
constexpr size_t kMaxSettings = 32;
constexpr size_t kMaxSettingOptions = 32;

std::string_view strip_bom(std::string_view text) {
    if (text.size() >= 3 && static_cast<unsigned char>(text[0]) == 0xEF &&
        static_cast<unsigned char>(text[1]) == 0xBB &&
        static_cast<unsigned char>(text[2]) == 0xBF) {
        text.remove_prefix(3);
    }
    return text;
}

bool contains_forbidden_text(std::string_view value) {
    for (const unsigned char ch : value) {
        if (ch == '<' || ch == '>' || ch < 0x20) return true;
    }
    return false;
}

const std::string& text_field(const Json& value, size_t max_utf16) {
    if (!value.is_string()) throw std::runtime_error("插件信息格式或过长");
    const std::string& text = value.as_string();
    if (utf8_is_blank(text) || utf16_length(text) > max_utf16 || contains_forbidden_text(text)) {
        throw std::runtime_error("插件信息格式或过长");
    }
    return text;
}

const std::string& config_text(const Json& value, size_t max_utf16, std::string_view message) {
    if (!value.is_string()) throw std::runtime_error(std::string(message));
    const std::string& text = value.as_string();
    if (utf16_length(text) > max_utf16 || !utf8_valid(text) ||
        text.find('\0') != std::string::npos) {
        throw std::runtime_error(std::string(message));
    }
    return text;
}

bool truthy(const Json& value) {
    switch (value.type()) {
        case Json::Type::Null:
            return false;
        case Json::Type::Boolean:
            return value.as_bool();
        case Json::Type::Number:
            return value.as_number() != 0.0;
        case Json::Type::String:
            return !value.as_string().empty();
        case Json::Type::Array:
        case Json::Type::Object:
            return true;
    }
    return false;
}

std::string json_quoted(std::string_view value) {
    return "\"" + json_escape(value) + "\"";
}

bool is_permission(std::string_view value) {
    return value == "player.read" || value == "player.control" || value == "video.read" ||
           value == "danmaku.control" || value == "ui" || value == "hotkey" ||
           value == "storage" || value == "data" || value == "home.read" ||
           value == "ui.view" || value == "home.ui" || value == "video.open";
}

bool valid_identifier(std::string_view value, size_t max_length = 48) {
    if (value.empty() || value.size() > max_length) return false;
    const auto alpha = [](unsigned char ch) {
        return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
    };
    const auto digit = [](unsigned char ch) { return ch >= '0' && ch <= '9'; };
    if (!alpha(static_cast<unsigned char>(value.front()))) return false;
    for (size_t i = 1; i < value.size(); ++i) {
        const unsigned char ch = static_cast<unsigned char>(value[i]);
        if (!alpha(ch) && !digit(ch) && ch != '_' && ch != '-') return false;
    }
    return true;
}

bool valid_asset_path(std::string_view value) {
    if (value.size() < 8 || value.size() > 120 || value.rfind("assets/", 0) != 0) return false;
    if (value.back() == '/' || value.find('\\') != std::string_view::npos ||
        value.find("//") != std::string_view::npos) {
        return false;
    }
    size_t start = 0;
    while (start < value.size()) {
        const size_t slash = value.find('/', start);
        const size_t end = slash == std::string_view::npos ? value.size() : slash;
        const std::string_view segment = value.substr(start, end - start);
        if (segment.empty() || segment == "." || segment == "..") return false;
        for (const unsigned char ch : segment) {
            const bool allowed = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') ||
                                 (ch >= '0' && ch <= '9') || ch == '_' || ch == '-' ||
                                 ch == '.';
            if (!allowed) return false;
        }
        if (slash == std::string_view::npos) break;
        start = slash + 1;
    }
    return true;
}

bool valid_image_asset(std::string_view value) {
    const auto ends_with = [&](std::string_view suffix) {
        return value.size() >= suffix.size() &&
               value.substr(value.size() - suffix.size()) == suffix;
    };
    return ends_with(".png") || ends_with(".jpg") || ends_with(".jpeg") ||
           ends_with(".webp") || ends_with(".svg");
}

std::optional<size_t> decoded_base64_size(std::string_view value) {
    if (value.empty() || value.size() % 4 != 0) return std::nullopt;
    size_t padding = 0;
    for (size_t i = 0; i < value.size(); ++i) {
        const unsigned char ch = static_cast<unsigned char>(value[i]);
        const bool alphabet = (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') ||
                              (ch >= '0' && ch <= '9') || ch == '+' || ch == '/';
        if (ch == '=') {
            if (i < value.size() - 2 || ++padding > 2) return std::nullopt;
        } else if (!alphabet || padding) {
            return std::nullopt;
        }
    }
    return (value.size() / 4) * 3 - padding;
}

bool valid_color(std::string_view value) {
    if (value.size() != 7 || value.front() != '#') return false;
    for (size_t i = 1; i < value.size(); ++i) {
        const char ch = value[i];
        if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') ||
              (ch >= 'A' && ch <= 'F'))) {
            return false;
        }
    }
    return true;
}

bool finite_number(const Json& value, double& out) {
    if (!value.is_number()) return false;
    out = value.as_number();
    if (!std::isfinite(out) || std::fabs(out) > 1000000000.0) return false;
    if (out != 0.0 && std::fabs(out) < 0.0001) return false;
    return true;
}

bool allowed_keys(const Json& object, std::initializer_list<std::string_view> allowed) {
    for (const auto& [key, value] : object.members()) {
        (void)value;
        bool found = false;
        for (const std::string_view name : allowed) {
            if (key == name) {
                found = true;
                break;
            }
        }
        if (!found) return false;
    }
    return true;
}

Json normalize_assets(const Json& root, bool& has_assets) {
    Json normalized = Json::object();
    has_assets = false;
    if (!root.has("assets")) return normalized;
    const Json& raw = root.get("assets");
    if (!raw.is_object() || raw.members().size() > kMaxAssets) {
        throw std::runtime_error("插件资源格式无效或超过 64 项");
    }
    size_t total = 0;
    for (const auto& [path, item] : raw.members()) {
        if (!valid_asset_path(path)) throw std::runtime_error("插件资源路径无效");
        if (!item.is_object() || !allowed_keys(item, {"encoding", "data"}) ||
            !item.has("encoding") || !item.has("data") ||
            !item.get("encoding").is_string() || !item.get("data").is_string()) {
            throw std::runtime_error("插件资源条目无效");
        }
        const std::string& encoding = item.get("encoding").as_string();
        const std::string& data = item.get("data").as_string();
        size_t size = 0;
        if (encoding == "utf8") {
            if (!utf8_valid(data)) throw std::runtime_error("文本资源不是有效 UTF-8");
            size = data.size();
        } else if (encoding == "base64") {
            const auto decoded = decoded_base64_size(data);
            if (!decoded) throw std::runtime_error("插件资源不是有效 Base64");
            size = *decoded;
        } else {
            throw std::runtime_error("插件资源编码仅支持 utf8 或 base64");
        }
        if (size > kMaxSingleAssetBytes) throw std::runtime_error("单个插件资源超过 2 MiB");
        total += size;
        if (total > kMaxAssetBytes) throw std::runtime_error("插件资源总计超过 5 MiB");
        Json entry = Json::object();
        entry.set("encoding", Json(encoding));
        entry.set("data", Json(data));
        normalized.set(path, std::move(entry));
    }
    has_assets = !normalized.members().empty();
    return normalized;
}

void validate_setting_value(const Json& field, const Json& value) {
    const std::string& type = field.get("type").as_string();
    if (type == "number") {
        double number = 0;
        if (!finite_number(value, number)) throw std::runtime_error("配置数字无效");
        if (field.has("min") && number < field.get("min").as_number()) {
            throw std::runtime_error("配置数字小于最小值");
        }
        if (field.has("max") && number > field.get("max").as_number()) {
            throw std::runtime_error("配置数字大于最大值");
        }
    } else if (type == "boolean") {
        if (!value.is_bool()) throw std::runtime_error("配置需要布尔值");
    } else if (type == "color") {
        if (!value.is_string() || !valid_color(value.as_string())) {
            throw std::runtime_error("配置颜色应为 #RRGGBB");
        }
    } else if (type == "select") {
        if (!value.is_string()) throw std::runtime_error("配置选项无效");
        bool found = false;
        for (const Json& option : field.get("options").items()) {
            if (option.get("value").as_string() == value.as_string()) {
                found = true;
                break;
            }
        }
        if (!found) throw std::runtime_error("配置选项不在可选范围");
    } else if (type == "string" || type == "textarea") {
        const size_t limit = type == "textarea" ? 8192 : 2048;
        (void)config_text(value, limit, "配置文本无效或过长");
    }
}

Json normalize_settings(const Json& manifest, bool& has_settings) {
    Json normalized = Json::array();
    has_settings = false;
    if (!manifest.has("settings")) return normalized;
    const Json& raw = manifest.get("settings");
    if (!raw.is_array() || raw.items().size() > kMaxSettings) {
        throw std::runtime_error("配置声明格式无效或超过 32 项");
    }
    std::set<std::string> keys;
    for (const Json& item : raw.items()) {
        if (!item.is_object() ||
            !allowed_keys(item, {"key", "type", "label", "description", "placeholder",
                                 "default", "min", "max", "step", "options"}) ||
            !item.has("key") || !item.get("key").is_string() ||
            !item.has("type") || !item.get("type").is_string() ||
            !item.has("label") || !item.get("label").is_string()) {
            throw std::runtime_error("配置声明条目无效");
        }
        const std::string& key = item.get("key").as_string();
        if (!valid_identifier(key) || !keys.insert(key).second) {
            throw std::runtime_error("配置声明 key 无效或重复");
        }
        const std::string& type = item.get("type").as_string();
        if (type != "string" && type != "textarea" && type != "number" &&
            type != "boolean" && type != "select" && type != "color") {
            throw std::runtime_error("配置声明类型不支持");
        }
        Json field = Json::object();
        field.set("key", Json(key));
        field.set("type", Json(type));
        field.set("label", Json(text_field(item.get("label"), 48)));
        if (item.has("description")) {
            field.set("description", Json(text_field(item.get("description"), 180)));
        }
        if (item.has("placeholder")) {
            if (type != "string" && type != "textarea") {
                throw std::runtime_error("只有文本配置支持 placeholder");
            }
            field.set("placeholder",
                      Json(config_text(item.get("placeholder"), 80, "配置 placeholder 无效")));
        }
        if (type != "number" &&
            (item.has("min") || item.has("max") || item.has("step"))) {
            throw std::runtime_error("只有数字配置支持 min、max 和 step");
        }
        if (type != "select" && item.has("options")) {
            throw std::runtime_error("只有选项配置支持 options");
        }
        if (type == "number") {
            double min = -1000000000.0, max = 1000000000.0, step = 0.0, value = 0.0;
            if (item.has("min")) {
                if (!finite_number(item.get("min"), min)) {
                    throw std::runtime_error("配置 min 无效");
                }
                field.set("min", item.get("min"));
            }
            if (item.has("max")) {
                if (!finite_number(item.get("max"), max)) {
                    throw std::runtime_error("配置 max 无效");
                }
                field.set("max", item.get("max"));
            }
            if (min >= max) throw std::runtime_error("配置 min 必须小于 max");
            if (item.has("step")) {
                if (!finite_number(item.get("step"), step) || step <= 0) {
                    throw std::runtime_error("配置 step 必须大于 0");
                }
                field.set("step", item.get("step"));
            }
            if (item.has("default")) {
                if (!finite_number(item.get("default"), value) || value < min || value > max) {
                    throw std::runtime_error("配置数字默认值无效");
                }
                field.set("default", item.get("default"));
            }
        } else if (type == "boolean") {
            if (item.has("default")) {
                if (!item.get("default").is_bool()) throw std::runtime_error("配置默认值需要布尔值");
                field.set("default", item.get("default"));
            }
        } else if (type == "color") {
            if (item.has("default")) {
                if (!item.get("default").is_string() ||
                    !valid_color(item.get("default").as_string())) {
                    throw std::runtime_error("配置颜色默认值应为 #RRGGBB");
                }
                field.set("default", item.get("default"));
            }
        } else if (type == "select") {
            if (!item.has("options") || !item.get("options").is_array() ||
                item.get("options").items().empty() ||
                item.get("options").items().size() > kMaxSettingOptions) {
                throw std::runtime_error("配置选项应为 1 到 32 项");
            }
            Json options = Json::array();
            std::set<std::string> values;
            for (const Json& option : item.get("options").items()) {
                if (!option.is_object() || !allowed_keys(option, {"value", "label"}) ||
                    !option.has("value") || !option.get("value").is_string() ||
                    !option.has("label") || !option.get("label").is_string()) {
                    throw std::runtime_error("配置选项条目无效");
                }
                const std::string& value =
                    config_text(option.get("value"), 80, "配置选项 value 无效");
                if (value.empty() || !values.insert(value).second) {
                    throw std::runtime_error("配置选项 value 为空或重复");
                }
                Json entry = Json::object();
                entry.set("value", Json(value));
                entry.set("label", Json(text_field(option.get("label"), 48)));
                options.push(std::move(entry));
            }
            field.set("options", std::move(options));
            if (item.has("default")) {
                const std::string& value =
                    config_text(item.get("default"), 80, "配置默认选项无效");
                if (!values.count(value)) throw std::runtime_error("配置默认选项不存在");
                field.set("default", Json(value));
            }
        } else {
            if (item.has("default")) {
                const size_t limit = type == "textarea" ? 4096 : 1024;
                field.set("default",
                          Json(config_text(item.get("default"), limit, "配置文本默认值无效")));
            }
        }
        normalized.push(std::move(field));
    }
    has_settings = !normalized.items().empty();
    return normalized;
}

Json array_of_strings(const std::vector<std::string>& values) {
    Json result = Json::array();
    for (const std::string& value : values) result.push(Json(value));
    return result;
}

struct CanonicalPackage {
    std::string slug;
    std::string name;
    std::string version;
    std::string author;
    std::string description;
    std::string help;
    std::vector<std::string> permissions;
    std::string source;
    std::string manifest_json;
    std::string canonical_json;
    std::string sha256;
    Json assets;
    bool has_api_level = false;
    int api_level = 1;
    bool has_client_versions = false;
    std::string client_versions;
    bool has_sdk_versions = false;
    std::string sdk_versions;
    bool has_settings = false;
    Json settings;
    bool has_preview = false;
    std::string preview;
    bool has_icon = false;
    std::string icon;
};

CanonicalPackage canonicalize(const Json& root) {
    if (!root.is_object()) throw std::runtime_error("需要 manifest_version 1 和 index.js");
    if (!allowed_keys(root, {"manifest", "source", "assets", "sha256"})) {
        throw std::runtime_error("插件包包含协议 1 未冻结的字段");
    }
    const Json& manifest = root.get("manifest");
    if (!manifest.is_object()) throw std::runtime_error("需要 manifest_version 1 和 index.js");
    if (!allowed_keys(manifest, {"manifest_version", "slug", "name", "version", "author",
                                 "description", "help", "category", "entry", "permissions",
                                 "api_level", "client_versions", "sdk_versions", "settings",
                                 "preview", "icon"})) {
        throw std::runtime_error("manifest 包含协议 1 未冻结的字段");
    }
    if (manifest.has("category") &&
        (!manifest.get("category").is_string() ||
         manifest.get("category").as_string() != "社区插件")) {
        throw std::runtime_error("category 在协议 1 中固定为社区插件");
    }
    const Json& manifest_version = manifest.get("manifest_version");
    const Json& entry = manifest.get("entry");
    if (!manifest_version.is_number() || manifest_version.as_number() != 1.0 ||
        !entry.is_string() || entry.as_string() != "index.js") {
        throw std::runtime_error("需要 manifest_version 1 和 index.js");
    }
    const Json& version_value = manifest.get("version");
    if (!version_value.is_string() || !is_valid_version(version_value.as_string())) {
        throw std::runtime_error("版本号应为 x.y.z");
    }
    const Json& permissions_value = manifest.get("permissions");
    if (!permissions_value.is_array() || permissions_value.items().size() > 12) {
        throw std::runtime_error("包含未知权限");
    }
    std::vector<std::string> permissions;
    permissions.reserve(permissions_value.items().size());
    for (const Json& item : permissions_value.items()) {
        if (!item.is_string() || !is_permission(item.as_string())) {
            throw std::runtime_error("包含未知权限");
        }
        permissions.push_back(item.as_string());
    }
    const bool home = std::any_of(permissions.begin(), permissions.end(), [](const std::string& p) {
        return p == "home.read" || p == "home.ui" || p == "video.open";
    });
    if (home && std::any_of(permissions.begin(), permissions.end(), [](const std::string& p) {
        return p == "player.read" || p == "player.control" || p == "video.read" ||
               p == "danmaku.control" || p == "hotkey";
    })) throw std::runtime_error("首页和播放器权限不能混用");
    const Json& source_value = root.get("source");
    if (!source_value.is_string() || source_value.as_string().size() > kMaxSourceBytes ||
        utf8_is_blank(source_value.as_string())) {
        throw std::runtime_error("入口为空或大于 128 KiB");
    }
    const Json& slug_value = manifest.get("slug");
    if (!slug_value.is_string() || !is_valid_slug(slug_value.as_string())) {
        throw std::runtime_error("插件标识无效或已保留");
    }

    CanonicalPackage out;
    out.slug = slug_value.as_string();
    out.name = text_field(manifest.get("name"), 48);
    out.version = version_value.as_string();
    out.author = text_field(manifest.get("author"), 60);
    out.description = text_field(manifest.get("description"), 180);
    const Json& help_value = truthy(manifest.get("help")) ? manifest.get("help") : manifest.get("description");
    out.help = text_field(help_value, 480);
    out.source = source_value.as_string();
    std::sort(permissions.begin(), permissions.end());
    permissions.erase(std::unique(permissions.begin(), permissions.end()), permissions.end());
    out.permissions = std::move(permissions);

    bool has_assets = false;
    out.assets = normalize_assets(root, has_assets);
    if (std::find(out.permissions.begin(), out.permissions.end(), "ui.view") != out.permissions.end()) {
        for (const auto* name : {"assets/view.html", "assets/view.css", "assets/view.js"}) {
            if (!out.assets.has(name)) throw std::runtime_error("缺少插件界面资源");
            const auto& asset = out.assets.get(name);
            const auto& data = asset.get("data").as_string();
            const size_t size = asset.get("encoding").as_string() == "base64"
                ? decoded_base64_size(data).value() : data.size();
            if (size > 131072) throw std::runtime_error("界面文件不能超过 128 KiB");
        }
    }

    if (manifest.has("api_level")) {
        const Json& level = manifest.get("api_level");
        if (!level.is_number()) throw std::runtime_error("当前协议只支持 API Level 1");
        const double value = level.as_number();
        if (value != 1.0) throw std::runtime_error("当前协议只支持 API Level 1");
        out.has_api_level = true;
        out.api_level = static_cast<int>(value);
    }
    if (manifest.has("client_versions")) {
        const Json& range = manifest.get("client_versions");
        if (!range.is_string() || !is_valid_version_range(range.as_string())) {
            throw std::runtime_error("client_versions 版本范围无效");
        }
        out.has_client_versions = true;
        out.client_versions = range.as_string();
    }
    if (manifest.has("sdk_versions")) {
        const Json& range = manifest.get("sdk_versions");
        if (!range.is_string() || !is_valid_version_range(range.as_string())) {
            throw std::runtime_error("sdk_versions 版本范围无效");
        }
        out.has_sdk_versions = true;
        out.sdk_versions = range.as_string();
    }
    out.settings = normalize_settings(manifest, out.has_settings);
    if (out.has_settings &&
        std::find(out.permissions.begin(), out.permissions.end(), "storage") ==
            out.permissions.end()) {
        throw std::runtime_error("settings 声明需要 storage 权限");
    }
    if (manifest.has("preview")) {
        const Json& value = manifest.get("preview");
        if (!value.is_string() || !valid_asset_path(value.as_string()) ||
            !valid_image_asset(value.as_string()) ||
            !out.assets.has(value.as_string())) {
            throw std::runtime_error("preview 必须引用 assets 下的图片资源");
        }
        out.has_preview = true;
        out.preview = value.as_string();
    }
    if (manifest.has("icon")) {
        const Json& value = manifest.get("icon");
        if (!value.is_string() || !valid_asset_path(value.as_string()) ||
            !valid_image_asset(value.as_string()) ||
            !out.assets.has(value.as_string())) {
            throw std::runtime_error("icon 必须引用 assets 下的图片资源");
        }
        out.has_icon = true;
        out.icon = value.as_string();
    }

    std::string manifest_json = "{\"manifest_version\":1,\"slug\":";
    manifest_json += json_quoted(out.slug);
    manifest_json += ",\"name\":";
    manifest_json += json_quoted(out.name);
    manifest_json += ",\"version\":";
    manifest_json += json_quoted(out.version);
    manifest_json += ",\"author\":";
    manifest_json += json_quoted(out.author);
    manifest_json += ",\"description\":";
    manifest_json += json_quoted(out.description);
    manifest_json += ",\"help\":";
    manifest_json += json_quoted(out.help);
    manifest_json += ",\"category\":\"社区插件\",\"entry\":\"index.js\",\"permissions\":";
    manifest_json += array_of_strings(out.permissions).dump();
    if (out.has_api_level) manifest_json += ",\"api_level\":" + std::to_string(out.api_level);
    if (out.has_client_versions) {
        manifest_json += ",\"client_versions\":" + json_quoted(out.client_versions);
    }
    if (out.has_sdk_versions) {
        manifest_json += ",\"sdk_versions\":" + json_quoted(out.sdk_versions);
    }
    if (out.has_settings) manifest_json += ",\"settings\":" + out.settings.dump();
    if (out.has_preview) manifest_json += ",\"preview\":" + json_quoted(out.preview);
    if (out.has_icon) manifest_json += ",\"icon\":" + json_quoted(out.icon);
    manifest_json += "}";
    out.manifest_json = manifest_json;
    out.canonical_json = "{\"manifest\":" + manifest_json + ",\"source\":" +
                         json_quoted(out.source);
    if (has_assets) out.canonical_json += ",\"assets\":" + out.assets.dump();
    out.canonical_json += "}";
    out.sha256 = sha256_hex(out.canonical_json);
    return out;
}

}  // namespace

bool is_reserved_slug(std::string_view value) noexcept {
    if (value == "constructor" || value == "prototype" || value == "con" ||
        value == "prn" || value == "aux" || value == "nul") {
        return true;
    }
    auto reserved_numbered = [&](std::string_view prefix) {
        if (value.size() != prefix.size() + 1 || value.substr(0, prefix.size()) != prefix) return false;
        return value.back() >= '0' && value.back() <= '9';
    };
    return reserved_numbered("com") || reserved_numbered("lpt");
}

bool is_valid_slug(std::string_view value) noexcept {
    if (value.size() < 2 || value.size() > 48) return false;
    if (value.front() < 'a' || value.front() > 'z') return false;
    for (size_t i = 1; i < value.size(); ++i) {
        const char ch = value[i];
        const bool allowed = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '-';
        if (!allowed) return false;
    }
    return !is_reserved_slug(value);
}

bool is_valid_version(std::string_view value) noexcept {
    size_t pos = 0;
    for (int part = 0; part < 3; ++part) {
        if (part > 0) {
            if (pos >= value.size() || value[pos] != '.') return false;
            ++pos;
        }
        if (pos >= value.size()) return false;
        if (value[pos] == '0') {
            ++pos;
        } else if (value[pos] >= '1' && value[pos] <= '9') {
            const size_t start = pos;
            ++pos;
            while (pos < value.size() && value[pos] >= '0' && value[pos] <= '9') ++pos;
            if (pos - start > 6) return false;
        } else {
            return false;
        }
    }
    return pos == value.size();
}

bool is_valid_version_range(std::string_view value) noexcept {
    if (value.empty() || value.size() > 80) return false;
    size_t pos = 0;
    bool saw = false;
    bool star = false;
    while (pos < value.size()) {
        while (pos < value.size() && value[pos] == ' ') ++pos;
        if (pos >= value.size()) break;
        const size_t start = pos;
        while (pos < value.size() && value[pos] != ' ') ++pos;
        const std::string_view token = value.substr(start, pos - start);
        if (token == "*") {
            if (saw) return false;
            star = true;
            saw = true;
            continue;
        }
        if (star) return false;
        size_t offset = 0;
        if (token.size() >= 2 &&
            ((token[0] == '>' && token[1] == '=') ||
             (token[0] == '<' && token[1] == '='))) {
            offset = 2;
        } else if (!token.empty() &&
                   (token[0] == '>' || token[0] == '<' || token[0] == '=' ||
                    token[0] == '^' || token[0] == '~')) {
            offset = 1;
        }
        if (offset >= token.size() || !is_valid_version(token.substr(offset))) return false;
        saw = true;
    }
    return saw;
}

Json normalize_config_json(std::string_view config_json, size_t limit) {
    if (config_json.size() > limit) {
        throw std::runtime_error("配置必须是 8 KiB 以内的 JSON 对象");
    }
    const std::string_view text = strip_bom(config_json);
    if (text.empty()) throw std::runtime_error("配置必须是 8 KiB 以内的 JSON 对象");
    Json parsed;
    try {
        parsed = Json::parse(text);
    } catch (const std::exception& error) {
        throw std::runtime_error(std::string("配置不是有效 JSON: ") + error.what());
    }
    if (!parsed.is_object()) throw std::runtime_error("配置必须是 8 KiB 以内的 JSON 对象");
    return parsed;
}

void validate_config_for_manifest(const Json& manifest, const Json& config) {
    if (!manifest.is_object() || !config.is_object()) return;
    if (!manifest.has("settings")) {
        if (!config.members().empty()) throw std::runtime_error("配置包含未声明字段");
        return;
    }
    const Json& settings = manifest.get("settings");
    if (!settings.is_array()) return;
    std::set<std::string> declared;
    for (const Json& field : settings.items()) declared.insert(field.get("key").as_string());
    for (const auto& [key, value] : config.members()) {
        (void)value;
        if (!declared.count(key)) {
            throw std::runtime_error("配置包含未声明字段 " + key);
        }
    }
    for (const Json& field : settings.items()) {
        const std::string& key = field.get("key").as_string();
        if (config.has(key)) validate_setting_value(field, config.get(key));
    }
}

PackageInfo validate_package(std::string_view raw, std::string_view approved_sha256) {
    if (raw.empty() || raw.size() > kMaxPackageBytes) {
        throw std::runtime_error("包文件为空或大于 8 MiB");
    }
    if (raw.find('\0') != std::string_view::npos) {
        throw std::runtime_error("包文件包含 NUL");
    }
    raw = strip_bom(raw);
    if (!utf8_valid(raw)) throw std::runtime_error("包文件不是有效 UTF-8");
    Json root;
    try {
        root = Json::parse(raw);
    } catch (const std::exception& error) {
        throw std::runtime_error(std::string("包 JSON 无效: ") + error.what());
    }
    const CanonicalPackage canonical = canonicalize(root);
    const Json& declared = root.get("sha256");
    if (!declared.is_string() || declared.as_string() != canonical.sha256) {
        throw std::runtime_error("包内容与 SHA-256 不一致，请重新打包");
    }
    if (!is_sha256_hex(approved_sha256)) {
        throw std::runtime_error("approved_sha256 无效");
    }
    if (ascii_lower(approved_sha256) != canonical.sha256) {
        throw std::runtime_error("digest not approved");
    }
    Json manifest = Json::object();
    manifest.set("manifest_version", Json(1));
    manifest.set("slug", Json(canonical.slug));
    manifest.set("name", Json(canonical.name));
    manifest.set("version", Json(canonical.version));
    manifest.set("author", Json(canonical.author));
    manifest.set("description", Json(canonical.description));
    manifest.set("help", Json(canonical.help));
    manifest.set("category", Json("社区插件"));
    manifest.set("entry", Json("index.js"));
    manifest.set("permissions", array_of_strings(canonical.permissions));
    if (canonical.has_api_level) manifest.set("api_level", Json(canonical.api_level));
    if (canonical.has_client_versions) {
        manifest.set("client_versions", Json(canonical.client_versions));
    }
    if (canonical.has_settings) manifest.set("settings", canonical.settings);
    if (canonical.has_preview) manifest.set("preview", Json(canonical.preview));
    if (canonical.has_icon) manifest.set("icon", Json(canonical.icon));
    PackageInfo out;
    out.manifest = std::move(manifest);
    out.source = canonical.source;
    out.assets = canonical.assets;
    out.sha256 = canonical.sha256;
    return out;
}

}  // namespace bb
