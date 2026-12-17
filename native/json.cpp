#include "json.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <stdexcept>

#include "util.h"

namespace bb {
namespace {

const Json& null_json() {
    static const Json value;
    return value;
}

void append_indent(std::string& out, int depth, int indent) {
    if (indent > 0) out.append(static_cast<size_t>(depth * indent), ' ');
}

void dump_into(const Json& value, std::string& out, int indent, int depth) {
    switch (value.type()) {
        case Json::Type::Null:
            out += "null";
            return;
        case Json::Type::Boolean:
            out += value.as_bool() ? "true" : "false";
            return;
        case Json::Type::Number: {
            const double number = value.as_number();
            if (!std::isfinite(number)) throw std::runtime_error("JSON 数字必须为有限值");
            if (number == 0.0) {
                out += '0';
                return;
            }
            char buffer[64] = {};
            for (int precision = 15; precision <= 17; ++precision) {
                std::snprintf(buffer, sizeof(buffer), "%.*g", precision, number);
                char* end = nullptr;
                const double parsed = std::strtod(buffer, &end);
                if (end && *end == '\0' && parsed == number) break;
            }
            out += buffer;
            return;
        }
        case Json::Type::String:
            out += '"';
            out += json_escape(value.as_string());
            out += '"';
            return;
        case Json::Type::Array: {
            const auto& items = value.items();
            out += '[';
            for (size_t i = 0; i < items.size(); ++i) {
                if (i) out += ',';
                if (indent >= 0) {
                    out += '\n';
                    append_indent(out, depth + 1, indent);
                }
                dump_into(items[i], out, indent, depth + 1);
            }
            if (indent >= 0 && !items.empty()) {
                out += '\n';
                append_indent(out, depth, indent);
            }
            out += ']';
            return;
        }
        case Json::Type::Object: {
            const auto& members = value.members();
            out += '{';
            bool first = true;
            for (const auto& [key, item] : members) {
                if (!first) out += ',';
                first = false;
                if (indent >= 0) {
                    out += '\n';
                    append_indent(out, depth + 1, indent);
                }
                out += '"';
                out += json_escape(key);
                out += "\":";
                if (indent >= 0) out += ' ';
                dump_into(item, out, indent, depth + 1);
            }
            if (indent >= 0 && !members.empty()) {
                out += '\n';
                append_indent(out, depth, indent);
            }
            out += '}';
            return;
        }
    }
}

class Parser {
public:
    explicit Parser(std::string_view input) : input_(input) {}

    Json parse() {
        skip_space();
        Json value = parse_value(0);
        skip_space();
        if (pos_ != input_.size()) fail("JSON 末尾存在多余内容");
        return value;
    }

private:
    static constexpr size_t kMaxDepth = 64;

    std::string_view input_;
    size_t pos_ = 0;

    [[noreturn]] void fail(const char* message) const {
        throw std::runtime_error(std::string(message) + "（偏移 " + std::to_string(pos_) + "）");
    }

    void skip_space() {
        while (pos_ < input_.size()) {
            const char c = input_[pos_];
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
                ++pos_;
            } else {
                break;
            }
        }
    }

    bool consume(char expected) {
        if (pos_ < input_.size() && input_[pos_] == expected) {
            ++pos_;
            return true;
        }
        return false;
    }

    Json parse_value(size_t depth) {
        if (depth > kMaxDepth) fail("JSON 嵌套过深");
        if (pos_ >= input_.size()) fail("JSON 意外结束");
        switch (input_[pos_]) {
            case 'n':
                expect_literal("null");
                return Json();
            case 't':
                expect_literal("true");
                return Json(true);
            case 'f':
                expect_literal("false");
                return Json(false);
            case '"':
                return Json(parse_string());
            case '[':
                return parse_array(depth);
            case '{':
                return parse_object(depth);
            default:
                return Json(parse_number());
        }
    }

    void expect_literal(std::string_view literal) {
        if (input_.substr(pos_, literal.size()) != literal) fail("JSON 字面量无效");
        pos_ += literal.size();
    }

    static int hex_value(char c) {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
    }

    unsigned parse_hex4() {
        if (pos_ + 4 > input_.size()) fail("Unicode 转义不完整");
        unsigned value = 0;
        for (int i = 0; i < 4; ++i) {
            const int digit = hex_value(input_[pos_++]);
            if (digit < 0) fail("Unicode 转义无效");
            value = (value << 4) | static_cast<unsigned>(digit);
        }
        return value;
    }

    static void append_utf8(std::string& out, unsigned codepoint) {
        if (codepoint <= 0x7F) {
            out.push_back(static_cast<char>(codepoint));
        } else if (codepoint <= 0x7FF) {
            out.push_back(static_cast<char>(0xC0 | (codepoint >> 6)));
            out.push_back(static_cast<char>(0x80 | (codepoint & 0x3F)));
        } else if (codepoint <= 0xFFFF) {
            out.push_back(static_cast<char>(0xE0 | (codepoint >> 12)));
            out.push_back(static_cast<char>(0x80 | ((codepoint >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (codepoint & 0x3F)));
        } else {
            out.push_back(static_cast<char>(0xF0 | (codepoint >> 18)));
            out.push_back(static_cast<char>(0x80 | ((codepoint >> 12) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | ((codepoint >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (codepoint & 0x3F)));
        }
    }

    std::string parse_string() {
        if (!consume('"')) fail("需要字符串");
        std::string out;
        while (pos_ < input_.size()) {
            const unsigned char c = static_cast<unsigned char>(input_[pos_++]);
            if (c == '"') {
                if (!utf8_valid(out)) fail("字符串不是有效 UTF-8");
                return out;
            }
            if (c < 0x20) fail("字符串包含未转义控制字符");
            if (c != '\\') {
                out.push_back(static_cast<char>(c));
                continue;
            }
            if (pos_ >= input_.size()) fail("字符串转义不完整");
            const char escaped = input_[pos_++];
            switch (escaped) {
                case '"': out.push_back('"'); break;
                case '\\': out.push_back('\\'); break;
                case '/': out.push_back('/'); break;
                case 'b': out.push_back('\b'); break;
                case 'f': out.push_back('\f'); break;
                case 'n': out.push_back('\n'); break;
                case 'r': out.push_back('\r'); break;
                case 't': out.push_back('\t'); break;
                case 'u': {
                    unsigned codepoint = parse_hex4();
                    if (codepoint >= 0xD800 && codepoint <= 0xDBFF) {
                        if (pos_ + 2 > input_.size() || input_[pos_] != '\\' || input_[pos_ + 1] != 'u')
                            fail("Unicode 代理对不完整");
                        pos_ += 2;
                        const unsigned low = parse_hex4();
                        if (low < 0xDC00 || low > 0xDFFF) fail("Unicode 代理对无效");
                        codepoint = 0x10000 + ((codepoint - 0xD800) << 10) + (low - 0xDC00);
                    } else if (codepoint >= 0xDC00 && codepoint <= 0xDFFF) {
                        fail("Unicode 代理对无效");
                    }
                    append_utf8(out, codepoint);
                    break;
                }
                default:
                    fail("未知字符串转义");
            }
        }
        fail("字符串未结束");
    }

    double parse_number() {
        const size_t start = pos_;
        if (consume('-')) {}
        if (pos_ >= input_.size()) fail("数字无效");
        if (input_[pos_] == '0') {
            ++pos_;
            if (pos_ < input_.size() && input_[pos_] >= '0' && input_[pos_] <= '9')
                fail("数字不能有前导零");
        } else {
            if (input_[pos_] < '1' || input_[pos_] > '9') fail("数字无效");
            while (pos_ < input_.size() && input_[pos_] >= '0' && input_[pos_] <= '9') ++pos_;
        }
        if (consume('.')) {
            const size_t digits = pos_;
            while (pos_ < input_.size() && input_[pos_] >= '0' && input_[pos_] <= '9') ++pos_;
            if (digits == pos_) fail("小数部分为空");
        }
        if (pos_ < input_.size() && (input_[pos_] == 'e' || input_[pos_] == 'E')) {
            ++pos_;
            if (pos_ < input_.size() && (input_[pos_] == '+' || input_[pos_] == '-')) ++pos_;
            const size_t digits = pos_;
            while (pos_ < input_.size() && input_[pos_] >= '0' && input_[pos_] <= '9') ++pos_;
            if (digits == pos_) fail("指数部分为空");
        }
        std::string token(input_.substr(start, pos_ - start));
        char* end = nullptr;
        const double number = std::strtod(token.c_str(), &end);
        if (!end || *end != '\0' || !std::isfinite(number)) fail("数字超出范围");
        return number;
    }

    Json parse_array(size_t depth) {
        consume('[');
        Json result = Json::array();
        skip_space();
        if (consume(']')) return result;
        for (;;) {
            skip_space();
            result.push(parse_value(depth + 1));
            skip_space();
            if (consume(']')) return result;
            if (!consume(',')) fail("数组缺少逗号");
        }
    }

    Json parse_object(size_t depth) {
        consume('{');
        Json result = Json::object();
        skip_space();
        if (consume('}')) return result;
        for (;;) {
            skip_space();
            if (pos_ >= input_.size() || input_[pos_] != '"') fail("对象键必须是字符串");
            std::string key = parse_string();
            skip_space();
            if (!consume(':')) fail("对象键后缺少冒号");
            skip_space();
            result.set(std::move(key), parse_value(depth + 1));
            skip_space();
            if (consume('}')) return result;
            if (!consume(',')) fail("对象缺少逗号");
        }
    }
};

}  // namespace

Json Json::array() {
    Json value;
    value.type_ = Type::Array;
    return value;
}

Json Json::object() {
    Json value;
    value.type_ = Type::Object;
    return value;
}

Json Json::parse(std::string_view text) {
    return Parser(text).parse();
}

bool Json::as_bool(bool fallback) const noexcept {
    return type_ == Type::Boolean ? boolean_ : fallback;
}

double Json::as_number(double fallback) const noexcept {
    return type_ == Type::Number ? number_ : fallback;
}

const std::string& Json::as_string() const {
    static const std::string empty;
    return type_ == Type::String ? string_ : empty;
}

std::string Json::string_or(std::string fallback) const {
    return type_ == Type::String ? string_ : std::move(fallback);
}

Json::Array& Json::items() {
    if (type_ != Type::Array) throw std::runtime_error("JSON 值不是数组");
    return array_;
}

const Json::Array& Json::items() const {
    if (type_ != Type::Array) throw std::runtime_error("JSON 值不是数组");
    return array_;
}

Json::Object& Json::members() {
    if (type_ != Type::Object) throw std::runtime_error("JSON 值不是对象");
    return object_;
}

const Json::Object& Json::members() const {
    if (type_ != Type::Object) throw std::runtime_error("JSON 值不是对象");
    return object_;
}

bool Json::has(std::string_view key) const noexcept {
    if (type_ != Type::Object) return false;
    return object_.find(std::string(key)) != object_.end();
}

const Json& Json::get(std::string_view key) const noexcept {
    if (type_ != Type::Object) return null_json();
    const auto iterator = object_.find(std::string(key));
    return iterator == object_.end() ? null_json() : iterator->second;
}

Json& Json::operator[](const std::string& key) {
    if (type_ == Type::Null) type_ = Type::Object;
    if (type_ != Type::Object) throw std::runtime_error("JSON 值不是对象");
    return object_[key];
}

void Json::set(std::string key, Json value) {
    if (type_ == Type::Null) type_ = Type::Object;
    if (type_ != Type::Object) throw std::runtime_error("JSON 值不是对象");
    object_.insert_or_assign(std::move(key), std::move(value));
}

void Json::push(Json value) {
    if (type_ == Type::Null) type_ = Type::Array;
    if (type_ != Type::Array) throw std::runtime_error("JSON 值不是数组");
    array_.push_back(std::move(value));
}

std::string Json::dump(int indent) const {
    if (indent < 0) indent = -1;
    std::string out;
    dump_into(*this, out, indent, 0);
    return out;
}

std::string json_escape(std::string_view value) {
    static const char hex[] = "0123456789abcdef";
    std::string out;
    out.reserve(value.size() + 8);
    for (const unsigned char c : value) {
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    out += "\\u00";
                    out.push_back(hex[(c >> 4) & 0xF]);
                    out.push_back(hex[c & 0xF]);
                } else {
                    out.push_back(static_cast<char>(c));
                }
        }
    }
    return out;
}

}  // namespace bb
