#include "state.h"

#include <stdexcept>

#include "util.h"

namespace bb {
namespace {

std::string_view strip_bom(std::string_view text) {
    if (text.size() >= 3 && static_cast<unsigned char>(text[0]) == 0xEF &&
        static_cast<unsigned char>(text[1]) == 0xBB &&
        static_cast<unsigned char>(text[2]) == 0xBF) {
        text.remove_prefix(3);
    }
    return text;
}

bool validate_state_shape(const Json& state, std::string& error) {
    if (!state.is_object()) {
        error = "插件状态必须是 JSON 对象";
        return false;
    }
    if (state.has("developer") && !state.get("developer").is_bool()) {
        error = "插件状态 developer 字段无效";
        return false;
    }
    if (state.has("plugins") && !state.get("plugins").is_object()) {
        error = "插件状态 plugins 字段无效";
        return false;
    }
    if (state.has("config") && !state.get("config").is_object()) {
        error = "插件状态 config 字段无效";
        return false;
    }
    if (state.has("safe_mode") && !state.get("safe_mode").is_bool()) {
        error = "插件状态 safe_mode 字段无效";
        return false;
    }
    if (state.has("failures") && !state.get("failures").is_object()) {
        error = "插件状态 failures 字段无效";
        return false;
    }
    return true;
}

}  // namespace

Json default_state() {
    Json state = Json::object();
    state.set("developer", Json(false));
    state.set("plugins", Json::object());
    state.set("config", Json::object());
    state.set("safe_mode", Json(false));
    state.set("failures", Json::object());
    return state;
}

bool load_state(const std::filesystem::path& path, Json& state, std::string& error) {
    error.clear();
    bool exists = false;
    const bool regular = path_is_regular_file_no_link(path, exists);
    if (!exists) {
        state = default_state();
        return true;
    }
    if (!regular) {
        error = "状态文件不可用（链接或不是普通文件）";
        return false;
    }
    std::string content;
    if (!read_file_limited(path, kMaxStateBytes, content, error)) return false;
    const std::string_view text = strip_bom(content);
    if (!utf8_valid(text)) {
        error = "插件状态不是有效 UTF-8";
        return false;
    }
    Json parsed;
    try {
        parsed = Json::parse(text);
    } catch (const std::exception& parse_error) {
        error = std::string("插件状态 JSON 无效: ") + parse_error.what();
        return false;
    }
    if (!validate_state_shape(parsed, error)) return false;
    if (!parsed.has("developer")) parsed.set("developer", Json(false));
    if (!parsed.has("plugins")) parsed.set("plugins", Json::object());
    if (!parsed.has("config")) parsed.set("config", Json::object());
    if (!parsed.has("safe_mode")) parsed.set("safe_mode", Json(false));
    if (!parsed.has("failures")) parsed.set("failures", Json::object());
    state = std::move(parsed);
    return true;
}

bool save_state(const std::filesystem::path& path, const Json& state, std::string& error) {
    error.clear();
    if (!validate_state_shape(state, error)) return false;
    std::string json;
    try {
        json = state.dump(-1);
    } catch (const std::exception& dump_error) {
        error = std::string("无法序列化插件状态: ") + dump_error.what();
        return false;
    }
    if (json.size() > kMaxStateBytes) {
        error = "插件存储已满";
        return false;
    }
    return write_file_atomic(path, json, error);
}

}  // namespace bb
