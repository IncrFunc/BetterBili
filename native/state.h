#pragma once

#include <filesystem>
#include <string>

#include "json.h"

namespace bb {

constexpr size_t kMaxStateBytes = 16777216;

Json default_state();
bool load_state(const std::filesystem::path& path, Json& state, std::string& error);
bool save_state(const std::filesystem::path& path, const Json& state, std::string& error);

}  // namespace bb
