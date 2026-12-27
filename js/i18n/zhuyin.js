// zhuyin.js — puts 注音 beside each Chinese character. Pure string functions.
// Ported from the sibling cube-quest-kids engine (shared with smile-jar), unchanged
// except for the ES module exports and an extended CHARS dictionary with flight words.
// Tones: 1st unmarked, 2nd ˊ, 3rd ˇ, 4th ˋ, neutral ˙.

/** @type {Readonly<Record<string, string>>} */
export const CHARS = {
    "歲": "ㄙㄨㄟˋ",
    "係": "ㄒㄧˋ", "帶": "ㄉㄞˋ", "亮": "ㄌㄧㄤˋ",
    "像": "ㄒㄧㄤˋ", "被": "ㄅㄟˋ", "扭": "ㄋㄧㄡˇ", "話": "ㄏㄨㄚˋ", "原": "ㄩㄢˊ", "地": "ㄉㄧˋ", "順": "ㄕㄨㄣˋ", "時": "ㄕˊ", "針": "ㄓㄣ", "逆": "ㄋㄧˋ", "翻": "ㄈㄢ",
    "任": "ㄖㄣˋ", "何": "ㄏㄜˊ", "問": "ㄨㄣˋ", "號": "ㄏㄠˋ", "確": "ㄑㄩㄝˋ", "定": "ㄉㄧㄥˋ", "複": "ㄈㄨˋ", "製": "ㄓˋ", "資": "ㄗ", "料": "ㄌㄧㄠˋ", "貼": "ㄊㄧㄝ", "人": "ㄖㄣˊ", "辦": "ㄅㄢˋ",
    "框": "ㄎㄨㄤ", "外": "ㄨㄞˋ", "條": "ㄊㄧㄠˊ", "些": "ㄒㄧㄝ", "歪": "ㄨㄞ",
    "方": "ㄈㄤ", "塊": "ㄎㄨㄞˋ", "大": "ㄉㄚˋ", "冒": "ㄇㄠˋ", "險": "ㄒㄧㄢˇ", "拍": "ㄆㄞ",
    "一": "ㄧ", "你": "ㄋㄧˇ", "的": "˙ㄉㄜ", "跟": "ㄍㄣ", "著": "˙ㄓㄜ", "轉": "ㄓㄨㄢˇ",
    "開": "ㄎㄞ", "始": "ㄕˇ", "掃": "ㄙㄠˇ", "描": "ㄇㄧㄠˊ", "自": "ㄗˋ", "己": "ㄐㄧˇ",
    "塗": "ㄊㄨˊ", "顏": "ㄧㄢˊ", "色": "ㄙㄜˋ", "沒": "ㄇㄟˊ", "有": "ㄧㄡˇ", "先": "ㄒㄧㄢ",
    "玩": "ㄨㄢˊ", "看": "ㄎㄢˋ", "首": "ㄕㄡˇ", "頁": "ㄧㄝˋ", "照": "ㄓㄠˋ", "片": "ㄆㄧㄢˋ",
    "只": "ㄓˇ", "留": "ㄌㄧㄡˊ", "在": "ㄗㄞˋ", "裝": "ㄓㄨㄤ", "置": "ㄓˋ", "上": "ㄕㄤˋ",
    "不": "ㄅㄨˋ", "會": "ㄏㄨㄟˋ", "傳": "ㄔㄨㄢˊ", "出": "ㄔㄨ", "去": "ㄑㄩˋ", "第": "ㄉㄧˋ",
    "面": "ㄇㄧㄢˋ", "共": "ㄍㄨㄥˋ", "把": "ㄅㄚˇ", "中": "ㄓㄨㄥ", "間": "ㄐㄧㄢ", "是": "ㄕˋ",
    "那": "ㄋㄚˋ", "給": "ㄍㄟˇ", "鏡": "ㄐㄧㄥˋ", "頭": "ㄊㄡˊ", "這": "ㄓㄜˋ", "重": "ㄔㄨㄥˊ",
    "起": "ㄑㄧˇ", "來": "ㄌㄞˊ", "拿": "ㄋㄚˊ", "對": "ㄉㄨㄟˋ", "了": "˙ㄌㄜ", "嗎": "˙ㄇㄚ",
    "再": "ㄗㄞˋ", "按": "ㄢˋ", "次": "ㄘˋ", "就": "ㄐㄧㄡˋ", "用": "ㄩㄥˋ", "張": "ㄓㄤ",
    "相": "ㄒㄧㄤˋ", "機": "ㄐㄧ", "打": "ㄉㄚˇ", "請": "ㄑㄧㄥˇ", "允": "ㄩㄣˇ", "許": "ㄒㄩˇ",
    "使": "ㄕˇ", "或": "ㄏㄨㄛˋ", "準": "ㄓㄨㄣˇ", "備": "ㄅㄟˋ", "選": "ㄒㄩㄢˇ", "個": "ㄍㄜˋ",
    "點": "ㄉㄧㄢˇ", "錯": "ㄘㄨㄛˋ", "格": "ㄍㄜˊ", "子": "˙ㄗ", "可": "ㄎㄜˇ", "以": "ㄧˇ",
    "都": "ㄉㄡ", "新": "ㄒㄧㄣ", "每": "ㄇㄟˇ", "要": "ㄧㄠˋ", "剛": "ㄍㄤ", "好": "ㄏㄠˇ",
    "數": "ㄕㄨˋ", "字": "ㄗˋ", "樣": "ㄧㄤˋ", "拼": "ㄆㄧㄣ", "手": "ㄕㄡˇ", "檢": "ㄐㄧㄢˇ",
    "查": "ㄔㄚˊ", "想": "ㄒㄧㄤˇ", "怎": "ㄗㄣˇ", "麼": "˙ㄇㄜ", "快": "ㄎㄨㄞˋ", "速": "ㄙㄨˋ",
    "解": "ㄐㄧㄝˇ", "很": "ㄏㄣˇ", "闖": "ㄔㄨㄤˇ", "關": "ㄍㄨㄢ", "學": "ㄒㄩㄝˊ", "習": "ㄒㄧˊ",
    "後": "ㄏㄡˋ", "完": "ㄨㄢˊ", "成": "ㄔㄥˊ", "喔": "ㄛ", "已": "ㄧˇ", "經": "ㄐㄧㄥ",
    "亂": "ㄌㄨㄢˋ", "它": "ㄊㄚ", "吧": "˙ㄅㄚ", "黃": "ㄏㄨㄤˊ", "朝": "ㄔㄠˊ", "綠": "ㄌㄩˋ",
    "向": "ㄒㄧㄤˋ", "步": "ㄅㄨˋ", "我": "ㄨㄛˇ", "回": "ㄏㄨㄟˊ", "兩": "ㄌㄧㄤˇ", "下": "ㄒㄧㄚˋ",
    "層": "ㄘㄥˊ", "往": "ㄨㄤˇ", "左": "ㄗㄨㄛˇ", "舵": "ㄉㄨㄛˋ", "右": "ㄧㄡˋ", "邊": "ㄅㄧㄢ", "前": "ㄑㄧㄢˊ",
    "圈": "ㄑㄩㄢ", "排": "ㄆㄞˊ", "走": "ㄗㄡˇ", "正": "ㄓㄥˋ", "幫": "ㄅㄤ", "家": "ㄐㄧㄚ",
    "最": "ㄗㄨㄟˋ", "位": "ㄨㄟˋ", "魔": "ㄇㄛˊ", "法": "ㄈㄚˇ", "電": "ㄉㄧㄢˋ", "梯": "ㄊㄧ",
    "搬": "ㄅㄢ", "畫": "ㄏㄨㄚˋ", "十": "ㄕˊ", "小": "ㄒㄧㄠˇ", "魚": "ㄩˊ", "角": "ㄐㄧㄠˇ",
    "換": "ㄏㄨㄢˋ", "白": "ㄅㄞˊ", "落": "ㄌㄨㄛˋ", "二": "ㄦˋ", "做": "ㄗㄨㄛˋ", "旁": "ㄆㄤˊ",
    "也": "ㄧㄝˇ", "和": "ㄏㄜˊ", "放": "ㄈㄤˋ", "四": "ㄙˋ", "讓": "ㄖㄤˋ", "全": "ㄑㄩㄢˊ",
    "部": "ㄅㄨˋ", "變": "ㄅㄧㄢˋ", "到": "ㄉㄠˋ", "發": "ㄈㄚ", "過": "ㄍㄨㄛˋ", "太": "ㄊㄞˋ",
    "棒": "ㄅㄤˋ", "單": "ㄉㄢ", "橘": "ㄐㄩˊ", "紅": "ㄏㄨㄥˊ", "藍": "ㄌㄢˊ",
    // flight words and landmark names (pilot-quest-kids)
    "飛": "ㄈㄟ", "跑": "ㄆㄠˇ", "道": "ㄉㄠˋ", "降": "ㄐㄧㄤˋ", "油": "ㄧㄡˊ", "門": "ㄇㄣˊ", "輪": "ㄌㄨㄣˊ", "鈕": "ㄋㄧㄡˇ",
    "襟": "ㄐㄧㄣ", "翼": "ㄧˋ", "推": "ㄊㄨㄟ", "拉": "ㄌㄚ", "收": "ㄕㄡ", "低": "ㄉㄧ", "高": "ㄍㄠ", "慢": "ㄇㄢˋ",
    "輕": "ㄑㄧㄥ", "停": "ㄊㄧㄥˊ", "住": "ㄓㄨˋ", "抬": "ㄊㄞˊ", "指": "ㄓˇ", "示": "ㄕˋ", "標": "ㄅㄧㄠ", "直": "ㄓˊ",
    "找": "ㄓㄠˇ", "現": "ㄒㄧㄢˋ", "還": "ㄏㄞˊ", "等": "ㄉㄥˇ", "度": "ㄉㄨˋ", "表": "ㄅㄧㄠˇ", "試": "ㄕˋ", "碰": "ㄆㄥˋ",
    "行": "ㄒㄧㄥˊ", "員": "ㄩㄢˊ", "務": "ㄨˋ", "由": "ㄧㄡˊ", "船": "ㄔㄨㄢˊ", "火": "ㄏㄨㄛˇ", "箭": "ㄐㄧㄢˋ", "台": "ㄊㄞˊ",
    "北": "ㄅㄟˇ", "樓": "ㄌㄡˊ", "艾": "ㄞˋ", "菲": "ㄈㄟ", "爾": "ㄦˇ", "鐵": "ㄊㄧㄝˇ", "塔": "ㄊㄚˇ", "巴": "ㄅㄚ",
    "黎": "ㄌㄧˊ", "金": "ㄐㄧㄣ", "非": "ㄈㄟ", "常": "ㄔㄤˊ", "古": "ㄍㄨˇ", "老": "ㄌㄠˇ", "女": "ㄋㄩˇ", "神": "ㄕㄣˊ",
    "她": "ㄊㄚ", "舉": "ㄐㄩˇ", "炬": "ㄐㄩˋ", "富": "ㄈㄨˋ", "士": "ㄕˋ", "山": "ㄕㄢ", "日": "ㄖˋ", "本": "ㄅㄣˇ",
    "萬": "ㄨㄢˋ", "里": "ㄌㄧˇ", "長": "ㄔㄤˊ", "城": "ㄔㄥˊ", "雪": "ㄒㄩㄝˇ", "梨": "ㄌㄧˊ", "歌": "ㄍㄜ", "劇": "ㄐㄩˋ",
    "院": "ㄩㄢˋ", "屋": "ㄨ", "頂": "ㄉㄧㄥˇ", "帆": "ㄈㄢˊ", "笨": "ㄅㄣˋ", "鐘": "ㄓㄨㄥ",
    "目": "ㄇㄨˋ", "顯": "ㄒㄧㄢˇ", "護": "ㄏㄨˋ", "能": "ㄋㄥˊ", "蓋": "ㄍㄞˋ", "章": "ㄓㄤ", "天": "ㄊㄧㄢ", "空": "ㄎㄨㄥ",
};

/** Readings that depend on the word. @type {Readonly<Record<string, readonly string[]>>} */
export const PHRASES = {
  "轉圈": ["ㄓㄨㄢˋ", "ㄑㄩㄢ"],
};

/**
 * HTML-escapes a string.
 * @param {unknown} s
 * @returns {string}
 */
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    /** @type {Record<string, string>} */ ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

/**
 * @param {string} ch
 * @returns {boolean}
 */
export function isHan(ch) {
  const c = ch.codePointAt(0) ?? 0;
  return c >= 0x4e00 && c <= 0x9fff;
}

// Bopomofo to the RIGHT of the character. Symbols stack vertically; the tone
// mark sits BESIDE the column (2nd/3rd/4th to the right, neutral ˙ on top).
/** @type {Readonly<Record<string, 1>>} */
const TONE_MARKS = { "ˊ": 1, "ˇ": 1, "ˋ": 1, "˙": 1 };

/**
 * @param {string} ch
 * @param {string} zh
 * @returns {string}
 */
function ruby(ch, zh) {
  let base = zh, tone = "", neutral = false;
  if (zh[0] === "˙") { neutral = true; tone = "˙"; base = zh.slice(1); }
  else {
    const last = zh[zh.length - 1] ?? "";
    if (TONE_MARKS[last]) { tone = last; base = zh.slice(0, -1); }
  }
  const baseSpan = `<span class="zy-b">${esc(base)}</span>`;
  let cluster;
  if (neutral) cluster = `<span class="zy-z zy-neu"><span class="zy-t">${esc(tone)}</span>${baseSpan}</span>`;
  else if (tone) cluster = `<span class="zy-z">${baseSpan}<span class="zy-t">${esc(tone)}</span></span>`;
  else cluster = `<span class="zy-z">${baseSpan}</span>`;
  return `<span class="zy"><span class="zy-c">${esc(ch)}</span>${cluster}</span>`;
}

/**
 * Returns HTML with zhuyin ruby beside every known Han character; everything else escaped.
 * @param {string} str
 * @returns {string}
 */
export function annotate(str) {
  let out = "";
  let i = 0;
  while (i < str.length) {
    let matched = false;
    for (let len = 4; len >= 2; len--) {
      const sub = str.substr(i, len);
      const reading = PHRASES[sub];
      if (reading) {
        for (let k = 0; k < sub.length; k++) out += ruby(sub[k] ?? "", reading[k] ?? "");
        i += len;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const ch = str[i] ?? "";
    const reading = CHARS[ch];
    if (isHan(ch) && reading) out += ruby(ch, reading);
    else out += esc(ch);
    i++;
  }
  return out;
}
