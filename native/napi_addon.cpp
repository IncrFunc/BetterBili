#define WIN32_LEAN_AND_MEAN
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <exception>
#include <filesystem>
#include <limits>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

#include "core.h"
#include "json.h"
#include "package.h"
#include "resources.h"
#include "state.h"
#include "util.h"
#include "build-deps/version.inc"

namespace {

using napi_env = void*;
using napi_value = void*;
using napi_callback_info = void*;
using napi_status = int;
using napi_callback = napi_value (*)(napi_env, napi_callback_info);
using napi_valuetype = int;

constexpr napi_valuetype napi_undefined_type = 0;
constexpr napi_valuetype napi_null_type = 1;
constexpr napi_valuetype napi_boolean_type = 2;
constexpr napi_valuetype napi_number_type = 3;
constexpr napi_valuetype napi_string_type = 4;
constexpr napi_valuetype napi_symbol_type = 5;
constexpr napi_valuetype napi_object_type = 6;
constexpr napi_valuetype napi_function_type = 7;
constexpr napi_valuetype napi_external_type = 8;
constexpr napi_valuetype napi_bigint_type = 9;
constexpr size_t napi_auto_length = static_cast<size_t>(-1);

struct NapiApi {
    napi_status (*get_cb_info)(napi_env, napi_callback_info, size_t*, napi_value*, napi_value*, void*) = nullptr;
    napi_status (*typeof_value)(napi_env, napi_value, napi_valuetype*) = nullptr;
    napi_status (*get_value_string_utf8)(napi_env, napi_value, char*, size_t, size_t*) = nullptr;
    napi_status (*get_value_int32)(napi_env, napi_value, int32_t*) = nullptr;
    napi_status (*get_value_double)(napi_env, napi_value, double*) = nullptr;
    napi_status (*get_value_bool)(napi_env, napi_value, bool*) = nullptr;
    napi_status (*create_string_utf8)(napi_env, const char*, size_t, napi_value*) = nullptr;
    napi_status (*create_int32)(napi_env, int32_t, napi_value*) = nullptr;
    napi_status (*create_double)(napi_env, double, napi_value*) = nullptr;
    napi_status (*get_boolean)(napi_env, bool, napi_value*) = nullptr;
    napi_status (*get_undefined)(napi_env, napi_value*) = nullptr;
    napi_status (*get_null)(napi_env, napi_value*) = nullptr;
    napi_status (*create_object)(napi_env, napi_value*) = nullptr;
    napi_status (*create_array_with_length)(napi_env, size_t, napi_value*) = nullptr;
    napi_status (*set_element)(napi_env, napi_value, uint32_t, napi_value) = nullptr;
    napi_status (*set_named_property)(napi_env, napi_value, const char*, napi_value) = nullptr;
    napi_status (*create_function)(napi_env, const char*, size_t, napi_callback, void*, napi_value*) = nullptr;
    napi_status (*throw_error)(napi_env, const char*, const char*) = nullptr;
    napi_status (*throw_type_error)(napi_env, const char*, const char*) = nullptr;
};

NapiApi g_api;

template <typename Function>
bool resolve_symbol(HMODULE module, const char* name, Function& target) {
    if (!module) return false;
    const FARPROC proc = GetProcAddress(module, name);
    if (!proc) return false;
    static_assert(sizeof(target) == sizeof(proc));
    std::memcpy(&target, &proc, sizeof(target));
    return true;
}

bool resolve_api_from(HMODULE module) {
    return resolve_symbol(module, "napi_get_cb_info", g_api.get_cb_info) &&
           resolve_symbol(module, "napi_typeof", g_api.typeof_value) &&
           resolve_symbol(module, "napi_get_value_string_utf8", g_api.get_value_string_utf8) &&
           resolve_symbol(module, "napi_get_value_int32", g_api.get_value_int32) &&
           resolve_symbol(module, "napi_get_value_double", g_api.get_value_double) &&
           resolve_symbol(module, "napi_get_value_bool", g_api.get_value_bool) &&
           resolve_symbol(module, "napi_create_string_utf8", g_api.create_string_utf8) &&
           resolve_symbol(module, "napi_create_int32", g_api.create_int32) &&
           resolve_symbol(module, "napi_create_double", g_api.create_double) &&
           resolve_symbol(module, "napi_get_boolean", g_api.get_boolean) &&
           resolve_symbol(module, "napi_get_undefined", g_api.get_undefined) &&
           resolve_symbol(module, "napi_get_null", g_api.get_null) &&
           resolve_symbol(module, "napi_create_object", g_api.create_object) &&
           resolve_symbol(module, "napi_create_array_with_length", g_api.create_array_with_length) &&
           resolve_symbol(module, "napi_set_element", g_api.set_element) &&
           resolve_symbol(module, "napi_set_named_property", g_api.set_named_property) &&
           resolve_symbol(module, "napi_create_function", g_api.create_function) &&
           resolve_symbol(module, "napi_throw_error", g_api.throw_error) &&
           resolve_symbol(module, "napi_throw_type_error", g_api.throw_type_error);
}

bool ensure_api() {
    static const bool ready = [] {
        if (resolve_api_from(GetModuleHandleW(nullptr))) return true;
        if (resolve_api_from(GetModuleHandleW(L"node.dll"))) return true;
        return false;
    }();
    return ready;
}

bool set_property(napi_env env, napi_value object, const char* name, napi_value value) {
    return g_api.set_named_property(env, object, name, value) == 0;
}

napi_value make_string(napi_env env, std::string_view value) {
    napi_value result = nullptr;
    const char* data = value.empty() ? "" : value.data();
    if (g_api.create_string_utf8(env, data, value.size(), &result) != 0) return nullptr;
    return result;
}

napi_value make_bool(napi_env env, bool value) {
    napi_value result = nullptr;
    if (g_api.get_boolean(env, value, &result) != 0) return nullptr;
    return result;
}

napi_value make_int(napi_env env, int32_t value) {
    napi_value result = nullptr;
    if (g_api.create_int32(env, value, &result) != 0) return nullptr;
    return result;
}

napi_value make_number(napi_env env, double value) {
    napi_value result = nullptr;
    if (g_api.create_double(env, value, &result) != 0) return nullptr;
    return result;
}

napi_value make_null(napi_env env) {
    napi_value result = nullptr;
    if (g_api.get_null(env, &result) != 0) return nullptr;
    return result;
}

napi_value make_object(napi_env env) {
    napi_value result = nullptr;
    if (g_api.create_object(env, &result) != 0) return nullptr;
    return result;
}

napi_value throw_type_error(napi_env env, const char* message) {
    if (g_api.throw_type_error) (void)g_api.throw_type_error(env, nullptr, message);
    return nullptr;
}

size_t argument_count(napi_env env, napi_callback_info info, napi_value* argv, size_t capacity) {
    size_t count = capacity;
    if (g_api.get_cb_info(env, info, &count, argv, nullptr, nullptr) != 0) return 0;
    return count > capacity ? capacity : count;
}

bool read_string(napi_env env, napi_value value, std::string& out) {
    napi_valuetype type = -1;
    if (g_api.typeof_value(env, value, &type) != 0 || type != napi_string_type) return false;
    size_t length = 0;
    if (g_api.get_value_string_utf8(env, value, nullptr, 0, &length) != 0) return false;
    std::string buffer(length + 1, '\0');
    size_t copied = 0;
    if (length > 0 &&
        g_api.get_value_string_utf8(env, value, buffer.data(), buffer.size(), &copied) != 0) {
        return false;
    }
    buffer.resize(copied);
    out = std::move(buffer);
    return true;
}

bool read_int32(napi_env env, napi_value value, int32_t& out) {
    napi_valuetype type = -1;
    if (g_api.typeof_value(env, value, &type) != 0 || type != napi_number_type) return false;
    return g_api.get_value_int32(env, value, &out) == 0;
}

bool json_to_napi(napi_env env, const bb::Json& value, napi_value& out);

bool json_to_napi(napi_env env, const bb::Json& value, napi_value& out) {
    switch (value.type()) {
        case bb::Json::Type::Null:
            out = make_null(env);
            return out != nullptr;
        case bb::Json::Type::Boolean:
            out = make_bool(env, value.as_bool());
            return out != nullptr;
        case bb::Json::Type::Number:
            out = make_number(env, value.as_number());
            return out != nullptr;
        case bb::Json::Type::String:
            out = make_string(env, value.as_string());
            return out != nullptr;
        case bb::Json::Type::Array: {
            const auto& items = value.items();
            if (g_api.create_array_with_length(env, items.size(), &out) != 0) return false;
            for (size_t i = 0; i < items.size(); ++i) {
                napi_value element = nullptr;
                if (!json_to_napi(env, items[i], element) ||
                    g_api.set_element(env, out, static_cast<uint32_t>(i), element) != 0) {
                    return false;
                }
            }
            return true;
        }
        case bb::Json::Type::Object: {
            out = make_object(env);
            if (!out) return false;
            for (const auto& [key, item] : value.members()) {
                napi_value converted = nullptr;
                if (!json_to_napi(env, item, converted) ||
                    g_api.set_named_property(env, out, key.c_str(), converted) != 0) {
                    return false;
                }
            }
            return true;
        }
    }
    return false;
}

std::string_view strip_bom(std::string_view text) {
    if (text.size() >= 3 && static_cast<unsigned char>(text[0]) == 0xEF &&
        static_cast<unsigned char>(text[1]) == 0xBB &&
        static_cast<unsigned char>(text[2]) == 0xBF) {
        text.remove_prefix(3);
    }
    return text;
}

napi_value fn_abi(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    (void)argument_count(env, info, argv, 1);
    return make_int(env, BB_CORE_ABI);
}

napi_value fn_version(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    (void)argument_count(env, info, argv, 1);
    return make_string(env, BB_CORE_VERSION);
}

napi_value fn_sdk_version(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    (void)argument_count(env, info, argv, 1);
    return make_string(env, BB_SDK_VERSION);
}

napi_value fn_client_version(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    (void)argument_count(env, info, argv, 1);
    return make_string(env, BB_CLIENT_VERSION);
}

napi_value fn_build_info(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    (void)argument_count(env, info, argv, 1);
    napi_value result = make_object(env);
    if (!result) return nullptr;
    if (!set_property(env, result, "version", make_string(env, BB_CORE_VERSION)) ||
        !set_property(env, result, "sdkVersion", make_string(env, BB_SDK_VERSION)) ||
        !set_property(env, result, "abi", make_int(env, BB_CORE_ABI)) ||
        !set_property(env, result, "clientVersion", make_string(env, BB_CLIENT_VERSION)) ||
        !set_property(env, result, "resourceCount", make_int(env, static_cast<int32_t>(bb::resource_names().size())))) {
        return nullptr;
    }
    return result;
}

napi_value fn_market_html(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    (void)argument_count(env, info, argv, 1);
    return make_string(env, bb::resource_bytes_view("market.html"));
}

napi_value fn_resource(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    const size_t argc = argument_count(env, info, argv, 1);
    std::string name;
    if (argc < 1 || !read_string(env, argv[0], name)) return throw_type_error(env, "resource(name): 需要字符串");
    if (!bb::has_resource(name)) return make_null(env);
    return make_string(env, bb::resource_bytes_view(name));
}

napi_value fn_resource_base64(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    const size_t argc = argument_count(env, info, argv, 1);
    std::string name;
    if (argc < 1 || !read_string(env, argv[0], name)) return throw_type_error(env, "resourceBase64(name): 需要字符串");
    if (!bb::has_resource(name)) return make_null(env);
    return make_string(env, bb::resource_base64(name));
}

napi_value fn_resource_names(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    (void)argument_count(env, info, argv, 1);
    const auto names = bb::resource_names();
    napi_value array = nullptr;
    if (g_api.create_array_with_length(env, names.size(), &array) != 0) return nullptr;
    for (size_t i = 0; i < names.size(); ++i) {
        napi_value item = make_string(env, names[i]);
        if (!item || g_api.set_element(env, array, static_cast<uint32_t>(i), item) != 0) return nullptr;
    }
    return array;
}

static double player_number(const bb::Json& object, const char* key) {
    const auto& value = object.get(key);
    if (!value.is_number()) throw std::invalid_argument(std::string("需要数字字段 ") + key);
    return value.as_number();
}

static std::vector<BB_TimeRange> player_ranges(const bb::Json& input, const char* key) {
    std::vector<BB_TimeRange> ranges;
    if (!input.has(key)) return ranges;
    const auto& array = input.get(key);
    if (!array.is_array() || array.items().size() > 4096)
        throw std::invalid_argument("播放区间必须是最多 4096 项的数组");
    for (const auto& range : array.items())
        ranges.push_back({player_number(range, "start"), player_number(range, "end")});
    return ranges;
}

napi_value fn_player_analyze(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    std::string raw;
    if (!argument_count(env, info, argv, 1) || !read_string(env, argv[0], raw) ||
        raw.size() > 512 * 1024)
        return throw_type_error(env, "playerAnalyze(json): 需要不超过 512 KiB 的 JSON 字符串");
    try {
        const auto input = bb::Json::parse(raw);
        const double time = player_number(input, "time");
        const double duration = player_number(input, "duration");
        const double speed = input.has("speed") ? player_number(input, "speed") : 1;
        const auto buffered = player_ranges(input, "buffered");
        const auto played = player_ranges(input, "played");
        BB_PlaybackMetrics m{};
        const auto rc = bb_player_analyze(time, duration, speed,
            buffered.data(), static_cast<uint32_t>(buffered.size()),
            played.data(), static_cast<uint32_t>(played.size()), &m);
        if (rc != BB_OK) return throw_type_error(env, "无效的播放位置、时长、速度或时间区间");
        auto output = bb::Json::object();
        output.set("progress", bb::Json(m.progress));
        output.set("remainingSeconds", bb::Json(m.remaining_seconds));
        output.set("remainingAtSpeed", bb::Json(m.remaining_at_speed));
        output.set("bufferedSeconds", bb::Json(m.buffered_seconds));
        output.set("bufferedAhead", bb::Json(m.buffered_ahead));
        output.set("playedSeconds", bb::Json(m.played_seconds));
        output.set("playedFraction", bb::Json(m.played_fraction));
        if (input.has("seekBy")) {
            double target = 0;
            if (bb_player_seek_by(time, duration, player_number(input, "seekBy"), &target) != BB_OK)
                return throw_type_error(env, "无效的跳转参数");
            output.set("seekTarget", bb::Json(target));
        }
        napi_value result = nullptr;
        return json_to_napi(env, output, result) ? result : nullptr;
    } catch (const std::exception& error) {
        return throw_type_error(env, error.what());
    }
}

napi_value fn_resource_manifest(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    (void)argument_count(env, info, argv, 1);
    try {
        const bb::Json manifest = bb::Json::parse(bb::resource_manifest_json());
        napi_value result = nullptr;
        if (!json_to_napi(env, manifest, result)) return nullptr;
        return result;
    } catch (const std::exception& error) {
        (void)g_api.throw_error(env, nullptr, error.what());
        return nullptr;
    }
}

napi_value fn_verify_resources(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    (void)argument_count(env, info, argv, 1);
    std::string error;
    const bool ok = bb::verify_resources(error);
    napi_value result = make_object(env);
    if (!result) return nullptr;
    if (!set_property(env, result, "ok", make_bool(env, ok)) ||
        !set_property(env, result, "count", make_int(env, static_cast<int32_t>(bb::resource_names().size()))) ||
        !set_property(env, result, "error", make_string(env, error))) {
        return nullptr;
    }
    return result;
}

napi_value package_result(napi_env env,
                          bool ok,
                          std::string_view slug,
                          std::string_view sha256,
                          const bb::Json* manifest,
                          std::string_view error) {
    napi_value result = make_object(env);
    if (!result) return nullptr;
    napi_value manifest_value = make_null(env);
    if (manifest && !json_to_napi(env, *manifest, manifest_value)) return nullptr;
    if (!set_property(env, result, "ok", make_bool(env, ok)) ||
        !set_property(env, result, "slug", make_string(env, slug)) ||
        !set_property(env, result, "sha256", make_string(env, sha256)) ||
        !set_property(env, result, "manifest", manifest_value) ||
        !set_property(env, result, "error", make_string(env, error)) ||
        !set_property(env, result, "code", make_int(env, ok ? 0 : 1))) {
        return nullptr;
    }
    return result;
}

napi_value fn_validate_package(napi_env env, napi_callback_info info) {
    napi_value argv[3];
    const size_t argc = argument_count(env, info, argv, 3);
    std::string raw;
    std::string approved;
    if (argc < 2 || !read_string(env, argv[0], raw) || !read_string(env, argv[1], approved)) {
        return throw_type_error(env, "validatePackage(raw, approved, config?): 前两个参数需要字符串");
    }
    std::string config_text = "{}";
    if (argc >= 3) {
        napi_valuetype type = -1;
        if (g_api.typeof_value(env, argv[2], &type) != 0) return nullptr;
        if (type != napi_undefined_type && type != napi_null_type) {
            if (!read_string(env, argv[2], config_text)) {
                return throw_type_error(env, "validatePackage: config 需要 JSON 字符串");
            }
        }
    }
    try {
        const bb::Json config = bb::normalize_config_json(config_text, 8192);
        const bb::PackageInfo package = bb::validate_package(raw, approved);
        bb::validate_config_for_manifest(package.manifest, config);
        return package_result(env, true, package.manifest.get("slug").as_string(),
                              package.sha256, &package.manifest, {});
    } catch (const std::exception& error) {
        return package_result(env, false, {}, {}, nullptr, error.what());
    }
}

napi_value fn_validate_config(napi_env env, napi_callback_info info) {
    napi_value argv[2];
    const size_t argc = argument_count(env, info, argv, 2);
    std::string config_text;
    std::string manifest_text;
    if (argc < 1 || !read_string(env, argv[0], config_text)) {
        return throw_type_error(env, "validateConfig(config, manifest?): 需要 JSON 字符串");
    }
    if (argc >= 2) {
        napi_valuetype type = -1;
        if (g_api.typeof_value(env, argv[1], &type) != 0) return nullptr;
        if (type != napi_undefined_type && type != napi_null_type &&
            !read_string(env, argv[1], manifest_text)) {
            return throw_type_error(env, "validateConfig: manifest 需要 JSON 字符串");
        }
    }
    napi_value result = make_object(env);
    if (!result) return nullptr;
    std::string error;
    bool ok = false;
    try {
        const bb::Json config = bb::normalize_config_json(config_text, 8192);
        if (!manifest_text.empty()) {
            const bb::Json manifest = bb::Json::parse(manifest_text);
            if (!manifest.is_object()) throw std::runtime_error("manifest 需要 JSON 对象");
            bb::validate_config_for_manifest(manifest, config);
        }
        ok = true;
    } catch (const std::exception& failure) {
        error = failure.what();
    }
    if (!set_property(env, result, "ok", make_bool(env, ok)) ||
        !set_property(env, result, "error", make_string(env, error))) {
        return nullptr;
    }
    return result;
}

napi_value fn_state_load(napi_env env, napi_callback_info info) {
    napi_value argv[1];
    const size_t argc = argument_count(env, info, argv, 1);
    std::string path_text;
    if (argc < 1 || !read_string(env, argv[0], path_text)) {
        return throw_type_error(env, "stateLoad(path): 需要路径字符串");
    }
    napi_value result = make_object(env);
    if (!result) return nullptr;
    napi_value data = make_null(env);
    std::string error;
    bool ok = false;
    try {
        if (path_text.empty()) throw std::runtime_error("状态路径为空");
        bb::Json state;
        std::string failure;
        if (!bb::load_state(bb::path_from_utf8(path_text), state, failure)) {
            throw std::runtime_error(failure);
        }
        ok = json_to_napi(env, state, data);
        if (!ok) error = "无法返回插件状态";
    } catch (const std::exception& failure) {
        error = failure.what();
    }
    if (!set_property(env, result, "ok", make_bool(env, ok)) ||
        !set_property(env, result, "data", data) ||
        !set_property(env, result, "error", make_string(env, error))) {
        return nullptr;
    }
    return result;
}

napi_value fn_state_save(napi_env env, napi_callback_info info) {
    napi_value argv[2];
    const size_t argc = argument_count(env, info, argv, 2);
    std::string path_text;
    std::string json;
    if (argc < 2 || !read_string(env, argv[0], path_text) || !read_string(env, argv[1], json)) {
        return throw_type_error(env, "stateSave(path, json): 需要两个字符串");
    }
    napi_value result = make_object(env);
    if (!result) return nullptr;
    std::string error;
    bool ok = false;
    try {
        if (path_text.empty()) throw std::runtime_error("状态路径为空");
        if (json.size() > bb::kMaxStateBytes) throw std::runtime_error("插件存储已满");
        const std::string_view text = strip_bom(json);
        if (text.empty() || !bb::utf8_valid(text)) throw std::runtime_error("插件状态 JSON 无效");
        const bb::Json state = bb::Json::parse(text);
        ok = bb::save_state(bb::path_from_utf8(path_text), state, error);
    } catch (const std::exception& failure) {
        error = failure.what();
    }
    if (!set_property(env, result, "ok", make_bool(env, ok)) ||
        !set_property(env, result, "error", make_string(env, error))) {
        return nullptr;
    }
    return result;
}

napi_value fn_read_file(napi_env env, napi_callback_info info) {
    napi_value argv[2];
    const size_t argc = argument_count(env, info, argv, 2);
    std::string path_text;
    int32_t limit = 0;
    if (argc < 2 || !read_string(env, argv[0], path_text) || !read_int32(env, argv[1], limit)) {
        return throw_type_error(env, "readFile(path, limit): 需要路径和数字上限");
    }
    napi_value result = make_object(env);
    if (!result) return nullptr;
    napi_value data = make_string(env, "");
    std::string error;
    bool ok = false;
    try {
        if (path_text.empty()) throw std::runtime_error("文件路径为空");
        if (limit <= 0 || limit > static_cast<int32_t>(bb::kMaxStateBytes)) {
            throw std::runtime_error("文件大小上限无效");
        }
        std::string content;
        if (!bb::read_file_limited(bb::path_from_utf8(path_text),
                                   static_cast<size_t>(limit), content, error)) {
            ok = false;
        } else {
            data = make_string(env, content);
            ok = data != nullptr;
            if (!ok) error = "无法返回文件内容";
        }
    } catch (const std::exception& failure) {
        error = failure.what();
    }
    if (!set_property(env, result, "ok", make_bool(env, ok)) ||
        !set_property(env, result, "data", data) ||
        !set_property(env, result, "error", make_string(env, error))) {
        return nullptr;
    }
    return result;
}

napi_value fn_write_file(napi_env env, napi_callback_info info) {
    napi_value argv[2];
    const size_t argc = argument_count(env, info, argv, 2);
    std::string path_text;
    std::string content;
    if (argc < 2 || !read_string(env, argv[0], path_text) || !read_string(env, argv[1], content)) {
        return throw_type_error(env, "writeFile(path, content): 需要两个字符串");
    }
    napi_value result = make_object(env);
    if (!result) return nullptr;
    std::string error;
    bool ok = false;
    try {
        if (path_text.empty()) throw std::runtime_error("文件路径为空");
        if (content.size() > bb::kMaxStateBytes) throw std::runtime_error("文件内容超过 16 MiB");
        ok = bb::write_file_atomic(bb::path_from_utf8(path_text), content, error);
    } catch (const std::exception& failure) {
        error = failure.what();
    }
    if (!set_property(env, result, "ok", make_bool(env, ok)) ||
        !set_property(env, result, "error", make_string(env, error))) {
        return nullptr;
    }
    return result;
}

bool register_function(napi_env env, napi_value exports, const char* name, napi_callback callback) {
    napi_value function = nullptr;
    if (g_api.create_function(env, name, napi_auto_length, callback, nullptr, &function) != 0) {
        return false;
    }
    return set_property(env, exports, name, function);
}

}  // namespace

extern "C" {

__declspec(dllexport) int32_t node_api_module_get_api_version_v1() {
    return 8;
}

__declspec(dllexport) napi_value napi_register_module_v1(napi_env env, napi_value exports) {
    if (!ensure_api()) return exports;
    (void)register_function(env, exports, "abi", fn_abi);
    (void)register_function(env, exports, "version", fn_version);
    (void)register_function(env, exports, "sdkVersion", fn_sdk_version);
    (void)register_function(env, exports, "clientVersion", fn_client_version);
    (void)register_function(env, exports, "buildInfo", fn_build_info);
    (void)register_function(env, exports, "playerAnalyze", fn_player_analyze);
    (void)register_function(env, exports, "marketHtml", fn_market_html);
    (void)register_function(env, exports, "resource", fn_resource);
    (void)register_function(env, exports, "resourceBase64", fn_resource_base64);
    (void)register_function(env, exports, "resourceNames", fn_resource_names);
    (void)register_function(env, exports, "resourceManifest", fn_resource_manifest);
    (void)register_function(env, exports, "verifyResources", fn_verify_resources);
    (void)register_function(env, exports, "validatePackage", fn_validate_package);
    (void)register_function(env, exports, "validateConfig", fn_validate_config);
    (void)register_function(env, exports, "stateLoad", fn_state_load);
    (void)register_function(env, exports, "stateSave", fn_state_save);
    (void)register_function(env, exports, "readFile", fn_read_file);
    (void)register_function(env, exports, "writeFile", fn_write_file);
    return exports;
}

}  // extern "C"
