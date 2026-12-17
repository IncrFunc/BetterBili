#include "core.h"
#include <algorithm>
#include <cmath>
#include <vector>

namespace {
bool valid_position(double time, double duration) {
    return std::isfinite(time) && std::isfinite(duration) &&
           duration > 0 && time >= 0 && time <= duration;
}

// Count overlapping playback only once. A gap ends contiguous buffering.
int summarize(const BB_TimeRange* data, uint32_t count, double time,
              double duration, double& total, double* ahead) {
    if (!count) return BB_OK;
    if (count > 4096) return BB_LIMIT;
    if (!data) return BB_INVALID;
    std::vector<BB_TimeRange> ranges(data, data + count);
    for (const auto& range : ranges) {
        if (!std::isfinite(range.start) || !std::isfinite(range.end) ||
            range.start > range.end) return BB_INVALID;
    }
    std::sort(ranges.begin(), ranges.end(),
              [](auto a, auto b) { return a.start < b.start; });
    double last = 0, contiguous_end = time;
    for (const auto& range : ranges) {
        const double start = std::max(last, range.start);
        const double end = std::min(duration, range.end);
        if (end <= start) continue;
        total += end - start;
        last = end;
        if (range.start <= contiguous_end) contiguous_end = std::max(contiguous_end, end);
    }
    if (ahead) *ahead = contiguous_end - time;
    total = std::min(total, duration);
    return BB_OK;
}
}

int bb_player_analyze(double time, double duration, double speed,
                      const BB_TimeRange* buffered, uint32_t buffered_count,
                      const BB_TimeRange* played, uint32_t played_count,
                      BB_PlaybackMetrics* out) {
    if (!out || !valid_position(time, duration) ||
        !std::isfinite(speed) || speed <= 0) return BB_INVALID;
    BB_PlaybackMetrics result{};
    result.progress = time / duration;
    result.remaining_seconds = duration - time;
    result.remaining_at_speed = result.remaining_seconds / speed;
    if (!std::isfinite(result.remaining_at_speed)) return BB_INVALID;
    try {
        int status = summarize(buffered, buffered_count, time, duration,
                               result.buffered_seconds, &result.buffered_ahead);
        if (status != BB_OK) return status;
        status = summarize(played, played_count, time, duration, result.played_seconds, nullptr);
        if (status != BB_OK) return status;
    } catch (...) { return BB_LIMIT; }
    result.played_fraction = result.played_seconds / duration;
    *out = result;
    return BB_OK;
}

int bb_player_seek_by(double time, double duration, double delta, double* out) {
    if (!out || !valid_position(time, duration) || !std::isfinite(delta)) return BB_INVALID;
    *out = std::clamp(time + delta, 0.0, duration);
    return BB_OK;
}
