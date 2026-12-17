#pragma once
#include <stdint.h>
#ifdef BB_BUILD
#define BB_API __declspec(dllexport)
#else
#define BB_API __declspec(dllimport)
#endif
#ifdef __cplusplus
extern "C" {
#endif
typedef struct BB_Instance BB_Instance;
// UTF-8. Return JSON valid until next callback, or NULL to reject. No reentry.
// Release all host resources for this instance on "dispose", even on failed loads.
typedef const char* (*BB_Call)(void* user, const char* op, const char* args_json);
enum { BB_OK=0, BB_INVALID=1, BB_STATE=2, BB_SCRIPT=3, BB_LIMIT=4 };
BB_API uint32_t bb_abi(void);
BB_API const char* bb_version(void);
BB_API const char* bb_sdk_version(void);
BB_API const char* bb_client_version(void);
BB_API BB_Instance* bb_create(BB_Call host, void* user);
BB_API int bb_load(BB_Instance*, const char* package_json, const char* approved_sha256,const char* config_json);
BB_API int bb_emit(BB_Instance*, const char* kind, const char* name);
// UTF-8 JSON (1..16384 bytes). Invalid input leaves the instance loaded.
BB_API int bb_emit_json(BB_Instance*, const char* kind, const char* name, const char* payload_json);
BB_API int bb_unload(BB_Instance*);
BB_API const char* bb_error(const BB_Instance*);
BB_API void bb_destroy(BB_Instance*);

// VOD analytics. Seconds, fractions in [0,1]. Caller owns all buffers.
// No shared session state. On error the output is unchanged.
typedef struct BB_TimeRange { double start, end; } BB_TimeRange;
typedef struct BB_PlaybackMetrics {
    double progress, remaining_seconds, remaining_at_speed;
    double buffered_seconds, buffered_ahead, played_seconds, played_fraction;
} BB_PlaybackMetrics;
BB_API int bb_player_analyze(double time, double duration, double speed,
    const BB_TimeRange* buffered, uint32_t buffered_count,
    const BB_TimeRange* played, uint32_t played_count, BB_PlaybackMetrics* out);
BB_API int bb_player_seek_by(double time, double duration, double delta, double* out);

// Embedded framework resources and integrity checks.
BB_API const char* bb_market_html(void);
BB_API const char* bb_resource_manifest(void);
BB_API int bb_verify_resources(void);
#ifdef __cplusplus
}
#endif
