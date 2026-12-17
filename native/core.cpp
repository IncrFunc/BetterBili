#define WIN32_LEAN_AND_MEAN
#ifndef NOMINMAX
#define NOMINMAX
#endif

#include <cstddef>
#include <cstring>
#include <new>
#include <stdexcept>
#include <string>
#include <string_view>
#include <utility>

#include "core.h"
#include "json.h"
#include "package.h"
#include "resources.h"
#include "util.h"
#include "build-deps/version.inc"

namespace {

constexpr size_t kMaxPackageBytes = 8388608;
constexpr size_t kMaxConfigBytes = 8192;
constexpr size_t kMaxPayloadBytes = 16384;
constexpr size_t kMaxEmitNameBytes = 240;

bool read_bounded_cstr(const char* text, size_t max_bytes, std::string_view& out) {
    out = {};
    if (!text) return false;
    size_t length = 0;
    while (length <= max_bytes && text[length] != '\0') ++length;
    if (length > max_bytes) return false;
    out = std::string_view(text, length);
    return true;
}

}  // namespace

struct BB_Instance {
    BB_Call host = nullptr;
    void* user = nullptr;
    bool busy = false;
    bool loaded = false;
    bb::PackageInfo package;
    bb::Json config;
    std::string error;

    int fail(int code, std::string_view message) {
        error.assign(message.data(), message.size());
        return code;
    }

    int fail(int code, const char* message) {
        error = message ? message : "";
        return code;
    }

    void clear_error() {
        error.clear();
    }
};

namespace {

bool valid_emit_kind(std::string_view kind) {
    return kind == "event" || kind == "button" || kind == "hotkey";
}

int validate_emit_args(BB_Instance* instance,
                       const char* kind_text,
                       const char* name_text,
                       std::string_view& kind,
                       std::string_view& name) {
    if (!read_bounded_cstr(kind_text, 32, kind) || !valid_emit_kind(kind)) {
        return instance->fail(BB_INVALID, "invalid emit kind");
    }
    if (!read_bounded_cstr(name_text, kMaxEmitNameBytes, name) || name.empty() ||
        !bb::utf8_valid(name)) {
        return instance->fail(BB_INVALID, "invalid emit name");
    }
    return BB_OK;
}

}  // namespace

extern "C" {

uint32_t bb_abi() {
    return BB_CORE_ABI;
}

const char* bb_version() {
    return BB_CORE_VERSION;
}

const char* bb_sdk_version() {
    return BB_SDK_VERSION;
}

const char* bb_client_version() {
    return BB_CLIENT_VERSION;
}

BB_Instance* bb_create(BB_Call call, void* user) {
    if (!call) return nullptr;
    auto* instance = new (std::nothrow) BB_Instance();
    if (!instance) return nullptr;
    instance->host = call;
    instance->user = user;
    return instance;
}

const char* bb_error(const BB_Instance* instance) {
    return instance ? instance->error.c_str() : "null instance";
}

int bb_load(BB_Instance* instance,
            const char* package_json,
            const char* approved_sha256,
            const char* config_json) {
    if (!instance) return BB_INVALID;
    try {
        if (instance->busy || instance->loaded) {
            return instance->fail(BB_STATE, "instance already loaded or busy");
        }
        instance->clear_error();

        if (!package_json) return instance->fail(BB_INVALID, "package is required");
        std::string_view raw;
        if (!read_bounded_cstr(package_json, kMaxPackageBytes, raw)) {
            return instance->fail(BB_INVALID, "package exceeds 8 MiB");
        }
        if (raw.empty()) return instance->fail(BB_INVALID, "package is empty");

        std::string_view approved;
        if (!approved_sha256) return instance->fail(BB_INVALID, "approved_sha256 is required");
        if (!read_bounded_cstr(approved_sha256, 64, approved) || approved.size() != 64) {
            return instance->fail(BB_INVALID, "approved_sha256 无效");
        }

        std::string_view config_text = "{}";
        if (config_json) {
            if (!read_bounded_cstr(config_json, kMaxConfigBytes, config_text)) {
                return instance->fail(BB_INVALID, "配置必须是 8 KiB 以内的 JSON 对象");
            }
            if (config_text.empty()) {
                return instance->fail(BB_INVALID, "配置必须是 8 KiB 以内的 JSON 对象");
            }
        }

        bb::Json config;
        bb::PackageInfo package;
        try {
            config = bb::normalize_config_json(config_text, kMaxConfigBytes);
            package = bb::validate_package(raw, approved);
            bb::validate_config_for_manifest(package.manifest, config);
        } catch (const std::exception& error) {
            return instance->fail(BB_INVALID, error.what());
        }

        instance->package = std::move(package);
        instance->config = std::move(config);
        instance->loaded = true;
        return BB_OK;
    } catch (const std::exception& error) {
        return instance->fail(BB_LIMIT, error.what());
    } catch (...) {
        return instance->fail(BB_LIMIT, "internal error");
    }
}

int bb_emit(BB_Instance* instance, const char* kind_text, const char* name_text) {
    if (!instance) return BB_INVALID;
    try {
        if (instance->busy || !instance->loaded) {
            return instance->fail(BB_STATE, "plugin is not loaded");
        }
        std::string_view kind;
        std::string_view name;
        const int status = validate_emit_args(instance, kind_text, name_text, kind, name);
        if (status != BB_OK) return status;
        instance->clear_error();
        return BB_OK;
    } catch (const std::exception& error) {
        return instance->fail(BB_LIMIT, error.what());
    } catch (...) {
        return instance->fail(BB_LIMIT, "internal error");
    }
}

int bb_emit_json(BB_Instance* instance,
                 const char* kind_text,
                 const char* name_text,
                 const char* payload_text) {
    if (!instance) return BB_INVALID;
    try {
        if (instance->busy || !instance->loaded) {
            return instance->fail(BB_STATE, "plugin is not loaded");
        }
        std::string_view kind;
        std::string_view name;
        const int status = validate_emit_args(instance, kind_text, name_text, kind, name);
        if (status != BB_OK) return status;
        std::string_view payload;
        if (!payload_text || !read_bounded_cstr(payload_text, kMaxPayloadBytes, payload)) {
            return instance->fail(BB_INVALID, "payload must be 1..16384 bytes");
        }
        if (payload.empty() || !bb::utf8_valid(payload)) {
            return instance->fail(BB_INVALID, "payload must be valid UTF-8 JSON");
        }
        try {
            (void)bb::Json::parse(payload);
        } catch (const std::exception& error) {
            return instance->fail(BB_INVALID, std::string("invalid payload JSON: ") + error.what());
        }
        instance->clear_error();
        return BB_OK;
    } catch (const std::exception& error) {
        return instance->fail(BB_LIMIT, error.what());
    } catch (...) {
        return instance->fail(BB_LIMIT, "internal error");
    }
}

int bb_unload(BB_Instance* instance) {
    if (!instance) return BB_INVALID;
    try {
        if (instance->busy) return instance->fail(BB_STATE, "instance is busy");
        if (!instance->loaded) {
            instance->clear_error();
            return BB_OK;
        }
        instance->loaded = false;
        instance->package = bb::PackageInfo{};
        instance->config = bb::Json{};
        if (instance->host) {
            instance->busy = true;
            try {
                (void)instance->host(instance->user, "dispose", "[]");
            } catch (...) {
            }
            instance->busy = false;
        }
        instance->clear_error();
        return BB_OK;
    } catch (const std::exception& error) {
        instance->busy = false;
        return instance->fail(BB_LIMIT, error.what());
    } catch (...) {
        instance->busy = false;
        return instance->fail(BB_LIMIT, "internal error");
    }
}

void bb_destroy(BB_Instance* instance) {
    if (!instance || instance->busy) return;
    (void)bb_unload(instance);
    delete instance;
}

const char* bb_market_html() {
    return bb::market_html_cstr();
}

const char* bb_resource_manifest() {
    static const std::string manifest = bb::resource_manifest_json();
    return manifest.c_str();
}

int bb_verify_resources() {
    std::string error;
    return bb::verify_resources(error) ? BB_OK : BB_INVALID;
}

}  // extern "C"
