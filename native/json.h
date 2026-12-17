#pragma once

#include <cstddef>
#include <map>
#include <string>
#include <string_view>
#include <vector>

namespace bb {

// 自包含 JSON 实现：Core 不依赖任何第三方运行时或解析库。
class Json {
public:
    enum class Type { Null, Boolean, Number, String, Array, Object };
    using Array = std::vector<Json>;
    using Object = std::map<std::string, Json>;

    Json() = default;
    explicit Json(bool value) : type_(Type::Boolean), boolean_(value) {}
    explicit Json(double value) : type_(Type::Number), number_(value) {}
    explicit Json(int value) : type_(Type::Number), number_(static_cast<double>(value)) {}
    explicit Json(std::string value) : type_(Type::String), string_(std::move(value)) {}
    explicit Json(const char* value) : type_(Type::String), string_(value ? value : "") {}

    static Json array();
    static Json object();
    static Json parse(std::string_view text);

    Type type() const noexcept { return type_; }
    bool is_null() const noexcept { return type_ == Type::Null; }
    bool is_bool() const noexcept { return type_ == Type::Boolean; }
    bool is_number() const noexcept { return type_ == Type::Number; }
    bool is_string() const noexcept { return type_ == Type::String; }
    bool is_array() const noexcept { return type_ == Type::Array; }
    bool is_object() const noexcept { return type_ == Type::Object; }

    bool as_bool(bool fallback = false) const noexcept;
    double as_number(double fallback = 0.0) const noexcept;
    const std::string& as_string() const;
    std::string string_or(std::string fallback = {}) const;

    Array& items();
    const Array& items() const;
    Object& members();
    const Object& members() const;

    bool has(std::string_view key) const noexcept;
    const Json& get(std::string_view key) const noexcept;
    Json& operator[](const std::string& key);
    void set(std::string key, Json value);
    void push(Json value);

    std::string dump(int indent = -1) const;

private:
    Type type_ = Type::Null;
    bool boolean_ = false;
    double number_ = 0.0;
    std::string string_;
    Array array_;
    Object object_;
};

std::string json_escape(std::string_view value);

}  // namespace bb
