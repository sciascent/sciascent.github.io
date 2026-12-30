package io.researchsuites.app;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

final class MiniJson {
    private static final int MAX_DEPTH = 512;
    private int depth;
    private int i;
    private final String s;

    private MiniJson(String str) {
        this.s = str;
    }

    static Object parse(String str) {
        MiniJson miniJson = new MiniJson(str);
        miniJson.ws();
        Object value = miniJson.value();
        miniJson.ws();
        if (miniJson.i != miniJson.s.length()) {
            throw miniJson.err("unexpected data after the value");
        }
        return value;
    }

    private IllegalArgumentException err(String str) {
        return new IllegalArgumentException(str + " at character " + this.i);
    }

    private void ws() {
        while (this.i < this.s.length()) {
            char charAt = this.s.charAt(this.i);
            if (charAt != ' ' && charAt != '\n' && charAt != '\r' && charAt != '\t') {
                return;
            } else {
                this.i++;
            }
        }
    }

    private Object value() {
        if (this.i >= this.s.length()) {
            throw err("unexpected end");
        }
        switch (this.s.charAt(this.i)) {
            case '\"':
                return string();
            case '[':
                return array();
            case 'f':
                literal("false");
                return Boolean.FALSE;
            case 'n':
                literal("null");
                return null;
            case 't':
                literal("true");
                return Boolean.TRUE;
            case '{':
                return object();
            default:
                return number();
        }
    }

    private void literal(String str) {
        if (!this.s.startsWith(str, this.i)) {
            throw err("expected " + str);
        }
        this.i += str.length();
    }

    private Map<String, Object> object() {
        char charAt;
        int i = this.depth + 1;
        this.depth = i;
        if (i > MAX_DEPTH) {
            throw err("nested too deeply");
        }
        LinkedHashMap linkedHashMap = new LinkedHashMap();
        this.i++;
        ws();
        if (this.i >= this.s.length() || this.s.charAt(this.i) != '}') {
            do {
                ws();
                if (this.i >= this.s.length() || this.s.charAt(this.i) != '\"') {
                    throw err("expected a key");
                }
                String string = string();
                ws();
                if (this.i >= this.s.length() || this.s.charAt(this.i) != ':') {
                    throw err("expected ':'");
                }
                this.i++;
                ws();
                linkedHashMap.put(string, value());
                ws();
                if (this.i >= this.s.length()) {
                    throw err("unexpected end");
                }
                String str = this.s;
                int i2 = this.i;
                this.i = i2 + 1;
                charAt = str.charAt(i2);
                if (charAt == '}') {
                    this.depth--;
                }
            } while (charAt == ',');
            throw err("expected ',' or '}'");
        }
        this.i++;
        this.depth--;
        return linkedHashMap;
    }

    private List<Object> array() {
        char charAt;
        int i = this.depth + 1;
        this.depth = i;
        if (i > MAX_DEPTH) {
            throw err("nested too deeply");
        }
        ArrayList arrayList = new ArrayList();
        this.i++;
        ws();
        if (this.i >= this.s.length() || this.s.charAt(this.i) != ']') {
            do {
                ws();
                arrayList.add(value());
                ws();
                if (this.i >= this.s.length()) {
                    throw err("unexpected end");
                }
                String str = this.s;
                int i2 = this.i;
                this.i = i2 + 1;
                charAt = str.charAt(i2);
                if (charAt == ']') {
                    this.depth--;
                }
            } while (charAt == ',');
            throw err("expected ',' or ']'");
        }
        this.i++;
        this.depth--;
        return arrayList;
    }

    private String string() {
        this.i++;
        StringBuilder sb = new StringBuilder();
        while (this.i < this.s.length()) {
            String str = this.s;
            int i = this.i;
            this.i = i + 1;
            char charAt = str.charAt(i);
            if (charAt == '\"') {
                return sb.toString();
            }
            if (charAt == '\\') {
                if (this.i >= this.s.length()) {
                    throw err("unterminated escape");
                }
                String str2 = this.s;
                int i2 = this.i;
                this.i = i2 + 1;
                switch (str2.charAt(i2)) {
                    case '\"':
                        sb.append('\"');
                        break;
                    case '/':
                        sb.append('/');
                        break;
                    case '\\':
                        sb.append('\\');
                        break;
                    case 'b':
                        sb.append('\b');
                        break;
                    case 'f':
                        sb.append('\f');
                        break;
                    case 'n':
                        sb.append('\n');
                        break;
                    case 'r':
                        sb.append('\r');
                        break;
                    case 't':
                        sb.append('\t');
                        break;
                    case 'u':
                        if (this.i + 4 > this.s.length()) {
                            throw err("bad unicode escape");
                        }
                        try {
                            sb.append((char) Integer.parseInt(this.s.substring(this.i, this.i + 4), 16));
                            this.i += 4;
                            break;
                        } catch (NumberFormatException e) {
                            throw err("bad unicode escape");
                        }
                    default:
                        throw err("bad escape");
                }
            } else {
                if (charAt < ' ') {
                    throw err("control character in string");
                }
                sb.append(charAt);
            }
        }
        throw err("unterminated string");
    }

    private Object number() {
        int i = this.i;
        if (this.i < this.s.length() && this.s.charAt(this.i) == '-') {
            this.i++;
        }
        boolean z = false;
        while (this.i < this.s.length()) {
            char charAt = this.s.charAt(this.i);
            if (charAt >= '0' && charAt <= '9') {
                this.i++;
            } else {
                if (charAt != '.' && charAt != 'e' && charAt != 'E' && charAt != '+' && charAt != '-') {
                    break;
                }
                z = true;
                this.i++;
            }
        }
        String substring = this.s.substring(i, this.i);
        if (substring.isEmpty() || substring.equals("-")) {
            throw err("unexpected character");
        }
        if (!z) {
            try {
                return Long.valueOf(Long.parseLong(substring));
            } catch (NumberFormatException e) {
            }
        }
        try {
            return Double.valueOf(Double.parseDouble(substring));
        } catch (NumberFormatException e2) {
            throw err("bad number");
        }
    }

    static String stringify(Object obj) {
        StringBuilder sb = new StringBuilder();
        write(sb, obj);
        return sb.toString();
    }

    private static void write(StringBuilder sb, Object obj) {
        boolean z = true;
        if (obj == null) {
            sb.append("null");
            return;
        }
        if (obj instanceof String) {
            quote(sb, (String) obj);
            return;
        }
        if (obj instanceof Boolean) {
            sb.append(((Boolean) obj).booleanValue() ? "true" : "false");
            return;
        }
        if ((obj instanceof Double) || (obj instanceof Float)) {
            double doubleValue = ((Number) obj).doubleValue();
            if (Double.isNaN(doubleValue) || Double.isInfinite(doubleValue)) {
                sb.append("null");
                return;
            } else if (doubleValue != Math.rint(doubleValue) || Math.abs(doubleValue) >= 1.0E15d) {
                sb.append(Double.toString(doubleValue));
                return;
            } else {
                sb.append((long) doubleValue);
                return;
            }
        }
        if (obj instanceof Number) {
            sb.append(obj.toString());
            return;
        }
        if (obj instanceof Map) {
            sb.append('{');
            boolean z2 = true;
            for (Map.Entry entry : ((Map) obj).entrySet()) {
                if (!z2) {
                    sb.append(',');
                }
                quote(sb, String.valueOf(entry.getKey()));
                sb.append(':');
                write(sb, entry.getValue());
                z2 = false;
            }
            sb.append('}');
            return;
        }
        if (obj instanceof List) {
            sb.append('[');
            for (Object obj2 : (List) obj) {
                if (!z) {
                    sb.append(',');
                }
                write(sb, obj2);
                z = false;
            }
            sb.append(']');
            return;
        }
        quote(sb, obj.toString());
    }

    private static void quote(StringBuilder sb, String str) {
        sb.append('\"');
        for (int i = 0; i < str.length(); i++) {
            char charAt = str.charAt(i);
            switch (charAt) {
                case '\b':
                    sb.append("\\b");
                    break;
                case '\t':
                    sb.append("\\t");
                    break;
                case '\n':
                    sb.append("\\n");
                    break;
                case '\f':
                    sb.append("\\f");
                    break;
                case '\r':
                    sb.append("\\r");
                    break;
                case '\"':
                    sb.append("\\\"");
                    break;
                case '\\':
                    sb.append("\\\\");
                    break;
                default:
                    if (charAt >= ' ' && charAt != 8232 && charAt != 8233) {
                        sb.append(charAt);
                        break;
                    } else {
                        sb.append(String.format("\\u%04x", Integer.valueOf(charAt)));
                        break;
                    }
            }
        }
        sb.append('\"');
    }
}
