#define WIN32_LEAN_AND_MEAN
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <string_view>

#include "core.h"
#include "build-deps/version.inc"

namespace {

struct InstanceGuard {
    BB_Instance* value = nullptr;
    ~InstanceGuard() {
        if (value) bb_destroy(value);
    }
};

struct InstanceHost {
    unsigned disposals = 0;
    unsigned calls = 0;

    static const char* callback(void* user, const char* operation, const char* args) {
        (void)args;
        auto* host = static_cast<InstanceHost*>(user);
        if (host) ++host->calls;
        if (operation && std::string_view(operation) == "dispose") {
            if (host) ++host->disposals;
        }
        return "null";
    }
};

bool read_file(const std::filesystem::path& path, std::string& content, std::string& error) {
    std::ifstream stream(path, std::ios::binary | std::ios::ate);
    if (!stream) {
        error = "无法打开文件";
        return false;
    }
    const std::streampos size = stream.tellg();
    if (size <= 0 || size > 1048576) {
        error = "文件为空或大于 1 MiB";
        return false;
    }
    content.resize(static_cast<size_t>(size));
    stream.seekg(0);
    if (!stream.read(content.data(), static_cast<std::streamsize>(content.size()))) {
        error = "读取文件失败";
        return false;
    }
    if (content.find('\0') != std::string::npos) {
        error = "文件包含 NUL";
        return false;
    }
    return true;
}

bool expect(bool condition, const char* message) {
    if (!condition) std::cerr << "FAIL: " << message << "\n";
    return condition;
}

bool expect_instance(int actual, int expected, BB_Instance* instance, const char* label) {
    if (actual == expected) return true;
    std::cerr << "FAIL: " << label << " expected=" << expected << " actual=" << actual;
    if (instance) std::cerr << " error=" << bb_error(instance);
    std::cerr << "\n";
    return false;
}

bool test_valid_lifecycle(const std::string& raw, const char* approved) {
    InstanceHost host;
    InstanceGuard guard{bb_create(InstanceHost::callback, &host)};
    BB_Instance* instance = guard.value;
    if (!expect(instance != nullptr, "instance create")) return false;

    const char* initial_config = "{\"seconds\":5,\"quality\":\"auto\"}";
    if (!expect_instance(bb_load(instance, raw.c_str(), approved, initial_config), BB_OK,
                         instance, "load package")) return false;
    if (!expect_instance(bb_load(instance, raw.c_str(), approved, "{}"), BB_STATE,
                         instance, "duplicate load")) return false;
    if (!expect_instance(bb_emit(instance, "hotkey", "Alt+KeyX"), BB_OK, instance, "emit hotkey")) return false;
    if (!expect_instance(bb_emit(instance, "button", "执行操作"), BB_OK, instance, "emit button")) return false;
    if (!expect_instance(bb_emit_json(instance, "event", "progress", "{\"time\":30}"), BB_OK,
                         instance, "emit json")) return false;
    if (!expect_instance(bb_emit_json(instance, "event", "progress", "{"), BB_INVALID,
                         instance, "invalid payload json")) return false;
    if (!expect_instance(bb_emit_json(instance, "event", "progress", ""), BB_INVALID,
                         instance, "empty payload")) return false;
    const std::string oversized_payload(16385, '1');
    if (!expect_instance(bb_emit_json(instance, "event", "progress", oversized_payload.c_str()),
                         BB_INVALID, instance, "oversized payload")) return false;
    if (!expect_instance(bb_emit(instance, "bogus", "x"), BB_INVALID, instance, "invalid kind")) return false;
    if (!expect_instance(bb_emit(instance, "event", ""), BB_INVALID, instance, "empty emit name")) return false;
    // A rejected emit must not unload the instance.
    if (!expect_instance(bb_emit(instance, "event", "play"), BB_OK, instance, "emit after rejected")) return false;

    if (!expect_instance(bb_unload(instance), BB_OK, instance, "unload")) return false;
    if (!expect(host.disposals == 1, "dispose after unload")) return false;
    if (!expect_instance(bb_emit(instance, "event", "play"), BB_STATE, instance, "emit after unload")) return false;
    if (!expect_instance(bb_unload(instance), BB_OK, instance, "unload twice")) return false;
    if (!expect(host.disposals == 1, "dispose idempotent")) return false;

    if (!expect_instance(bb_load(instance, raw.c_str(), approved, "{\"seconds\":3}"), BB_OK,
                         instance, "reload")) return false;
    if (!expect_instance(bb_unload(instance), BB_OK, instance, "unload reload")) return false;
    if (!expect(host.disposals == 2, "dispose after reload")) return false;
    return true;
}

bool test_rejections(const std::string& raw, const char* approved) {
    InstanceHost host;
    InstanceGuard guard{bb_create(InstanceHost::callback, &host)};
    BB_Instance* instance = guard.value;
    if (!expect(instance != nullptr, "reject instance create")) return false;

    const std::string zero_sha(64, '0');
    if (!expect_instance(bb_load(instance, raw.c_str(), zero_sha.c_str(), "{}"), BB_INVALID,
                         instance, "wrong approved digest")) return false;
    if (!expect(std::strlen(bb_error(instance)) > 0, "wrong digest error")) return false;

    std::string tampered = raw;
    const size_t version_pos = tampered.find("1.0.0");
    if (!expect(version_pos != std::string::npos, "fixture version marker")) return false;
    tampered.replace(version_pos, 5, "1.0.1");
    if (!expect_instance(bb_load(instance, tampered.c_str(), approved, "{}"), BB_INVALID,
                         instance, "tampered package")) return false;

    if (!expect_instance(bb_load(instance, raw.c_str(), approved, "[]"), BB_INVALID,
                         instance, "array config")) return false;
    const std::string oversized_config = "{\"pad\":\"" + std::string(8200, 'a') + "\"}";
    if (!expect_instance(bb_load(instance, raw.c_str(), approved, oversized_config.c_str()),
                         BB_INVALID, instance, "oversized config")) return false;
    if (!expect_instance(bb_load(instance, raw.c_str(), approved, "{"), BB_INVALID,
                         instance, "malformed config")) return false;

    if (!expect_instance(bb_load(instance, raw.c_str(), approved, "{}"), BB_OK,
                         instance, "load after rejections")) return false;
    if (!expect_instance(bb_unload(instance), BB_OK, instance, "unload after rejections")) return false;
    if (!expect(host.disposals == 1, "dispose after rejections")) return false;
    return true;
}

bool test_destroy_disposes(const std::string& raw, const char* approved) {
    InstanceHost host;
    {
        InstanceGuard guard{bb_create(InstanceHost::callback, &host)};
        if (!expect(guard.value != nullptr, "destroy instance create")) return false;
        if (!expect_instance(bb_load(guard.value, raw.c_str(), approved, "{}"), BB_OK,
                             guard.value, "destroy load")) return false;
    }
    return expect(host.disposals == 1, "destroy disposes loaded instance");
}

bool run_self_test() {
    const BB_TimeRange ranges[] = {{20, 35}, {5, 20}, {40, 60}};
    BB_PlaybackMetrics metrics{};
    if (!expect(bb_player_analyze(10, 50, 2, ranges, 3, nullptr, 0, &metrics) == BB_OK &&
                metrics.buffered_seconds == 40 && metrics.buffered_ahead == 25 &&
                metrics.remaining_at_speed == 20, "native playback metrics")) return false;
    if (!expect(bb_player_analyze(10, 50, 2, nullptr, 1, nullptr, 0, &metrics) == BB_INVALID &&
                metrics.buffered_ahead == 25, "invalid ranges preserve output")) return false;
    if (!expect(bb_player_analyze(10, 50, 2, ranges, 4097, nullptr, 0, &metrics) == BB_LIMIT,
                "range count limit")) return false;
    double seek = 0;
    if (!expect(bb_player_seek_by(45, 50, 10, &seek) == BB_OK && seek == 50 &&
                bb_player_seek_by(10, 50, -15, &seek) == BB_OK && seek == 0,
                "native seek bounds")) return false;
    if (!expect(bb_abi() == BB_CORE_ABI, "abi version")) return false;
    if (!expect(bb_version() && std::string_view(bb_version()) == BB_CORE_VERSION, "core version")) return false;
    if (!expect(bb_sdk_version() && std::string_view(bb_sdk_version()) == BB_SDK_VERSION, "sdk version")) return false;
    if (!expect(bb_client_version() && std::string_view(bb_client_version()) == BB_CLIENT_VERSION,
                "client version")) return false;
    if (!expect(bb_verify_resources() == BB_OK, "embedded resource integrity")) return false;
    const char* html = bb_market_html();
    if (!expect(html && std::strlen(html) > 1000 && std::strstr(html, "BetterBili") != nullptr,
                "embedded market html")) return false;
    const char* manifest = bb_resource_manifest();
    if (!expect(manifest && std::strstr(manifest, "framework/bootstrap.cjs") != nullptr &&
                    std::strstr(manifest, "market.html") != nullptr,
                "embedded resource manifest")) return false;
    if (!expect(manifest && std::strstr(manifest, "rates.json") == nullptr &&
                    std::strstr(manifest, "bridge.js") == nullptr &&
                    std::strstr(manifest, ".bplugin") == nullptr,
                "pure framework resource manifest")) return false;

    std::cout << "PASS self-test version=" << bb_version()
              << " abi=" << bb_abi() << " resources=verified plugins=0\n";
    return true;
}

int run_file_mode(int argc, char** argv) {
    if (argc != 3 && argc != 5) {
        std::cerr << "Usage: BetterBili.TestHost [--self-test|file.bplugin approved_sha256 [kind name]]\n";
        return 2;
    }

    const std::filesystem::path file(argv[1]);
    std::string raw;
    std::string error;
    if (!expect(read_file(file, raw, error), "read package")) {
        std::cerr << error << "\n";
        return 2;
    }

    if (!expect(test_valid_lifecycle(raw, argv[2]), "valid lifecycle")) return 1;
    if (!expect(test_rejections(raw, argv[2]), "rejection lifecycle")) return 1;
    if (!expect(test_destroy_disposes(raw, argv[2]), "destroy lifecycle")) return 1;
    if (argc == 5) {
        InstanceHost host;
        InstanceGuard guard{bb_create(InstanceHost::callback, &host)};
        if (!expect(guard.value != nullptr, "emit instance create")) return 1;
        if (!expect_instance(bb_load(guard.value, raw.c_str(), argv[2], "{}"), BB_OK,
                             guard.value, "emit load")) return 1;
        if (!expect_instance(bb_emit(guard.value, argv[3], argv[4]), BB_OK,
                             guard.value, "emit")) return 1;
        if (!expect_instance(bb_unload(guard.value), BB_OK, guard.value, "emit unload")) return 1;
        if (!expect(host.disposals == 1, "emit dispose")) return 1;
    }

    std::cout << "PASS file=" << argv[1] << " lifecycle=ok\n";
    return 0;
}

}  // namespace

int main(int argc, char** argv) {
    SetConsoleOutputCP(CP_UTF8);
    if (argc == 1 || (argc == 2 && std::string_view(argv[1]) == "--self-test")) {
        return run_self_test() ? 0 : 1;
    }
    return run_file_mode(argc, argv);
}
