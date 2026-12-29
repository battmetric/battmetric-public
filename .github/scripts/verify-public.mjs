import { subtle } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

const ACTIVE_KEY_ID = "desktop-update-2026-09-30";
const TRUSTED_PUBLIC_KEYS = Object.freeze({
  "updates-2026-v1": "p_hcWjnxubs4FyAymf-05ByqUhn99JX1Kyo_IhCGT5Y",
  "updates-2026-v2": "PWJdoxBfEz_YkHdKUa4k4HpPELCclIK4543e5NQVF_U",
  [ACTIVE_KEY_ID]: "qtbJD2lV2PJlBmyTsmYEY9jdkCV2GEvx3G7_Pn34IVk",
});
const RELEASES = "https://github.com/battmetric/battmetric-public/releases";
const PLATFORMS = { macos: "macos-arm64", windows: "windows-x64" };
const PACKAGE_FIELDS = "version build revision tag artifact_name bytes sha256 platform_signature notarized";
const FILES = [
  ".gitignore", "LICENSE.md", "README.md", "SECURITY.md",
  "SHA256SUMS.txt", "SHA256SUMS-macos.txt", "SHA256SUMS-windows.txt",
  "appcasts/macos/stable.xml", "appcasts/windows/stable.xml",
  "channels/stable.json", "channels/stable-macos.json", "channels/stable-windows.json",
  "distribution.json", "docs/.nojekyll", "docs/index.html",
  ".github/workflows/verify-public.yml", ".github/scripts/verify-public.mjs",
];

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function fields(obj, names, label) {
  check(obj && typeof obj === "object" && !Array.isArray(obj)
    && isDeepStrictEqual(Object.keys(obj).sort(), names.split(" ").sort()), `${label}: unexpected or missing fields`);
}

function matchFields(actual, expected, label) {
  for (const [key, value] of Object.entries(expected)) {
    check(actual[key] === value, `${label}: ${key} mismatch`);
  }
}

function verifyFiles(root) {
  const missing = new Set(FILES);
  const extra = [];
  function visit(relative) {
    const file = path.join(root, relative);
    const stat = lstatSync(file);
    check(!stat.isSymbolicLink(), `Forbidden symlink: ${relative || root}`);
    if (relative === ".git") return; // Directory in a checkout, file in a worktree.
    if (stat.isDirectory()) {
      for (const name of readdirSync(file)) visit(path.posix.join(relative, name));
    } else {
      check(stat.isFile(), `Not a regular file: ${relative}`);
      if (!missing.delete(relative)) extra.push(relative);
      if (relative === "docs/.nojekyll") check(stat.size === 0, "docs/.nojekyll must be empty");
    }
  }
  visit("");
  check(!extra.length && !missing.size, [
    extra.length && `Unexpected files: ${extra.join(", ")}`,
    missing.size && `Missing files: ${[...missing].join(", ")}`,
  ].filter(Boolean).join("; "));
}

function version(value) {
  check(typeof value === "string" && /^(0|[1-9]\d*)(?:\.(0|[1-9]\d*)){2}$/.test(value), `Invalid version: ${value}`);
  return value.split(".").map(BigInt);
}

function compareVersions(a, b) {
  const left = version(a);
  const right = version(b);
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

function timestamp(value) {
  check(typeof value === "string" && /^(?!0000)\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.(?!000000)\d{6})?Z$/.test(value),
    "Invalid published_at");
  const date = new Date(value);
  check(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === value.slice(0, 19), "Invalid published_at");
  return date;
}

function checkTag(record) {
  version(record.version);
  const tag = typeof record.tag === "string" && /^v([\d.]+)(?:-r((\d{8})(?:-b([1-9]\d*))?))?$/.exec(record.tag);
  check(tag && tag[1] === record.version, "Invalid release tag");
  if (tag[3]) {
    const day = tag[3].replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3");
    timestamp(day + "T00:00:00Z");
  }
  if ("revision" in record) matchFields(record, { revision: tag[2] ?? null, build: tag[4] ?? null }, record.tag);
}

function checkArtifact(name, item) {
  check(Number.isSafeInteger(item.bytes) && item.bytes > 0, `${name}: invalid bytes`);
  check(typeof item.sha256 === "string" && /^[a-f0-9]{64}$/.test(item.sha256), `${name}: invalid sha256`);
  const status = item.platform_signature;
  check(typeof item.notarized === "boolean" && (name === "macos"
    ? status === "developer-id" || (status === "ad-hoc" && !item.notarized)
    : ["unsigned", "authenticode"].includes(status) && !item.notarized), `${name}: invalid signature status`);
}

function checkRelease(record) {
  timestamp(record.published_at);
  check(compareVersions(record.minimum_supported_version, record.version) <= 0, "Invalid minimum_supported_version");
  check(typeof record.mandatory === "boolean", "Invalid mandatory flag");
}

function verifyDistribution(data) {
  fields(data, "schema repository headline_version update_public_keys fallback_release legacy_channel platforms", "distribution.json");
  matchFields(data, { schema: 1, repository: "battmetric/battmetric-public" }, "distribution.json");
  version(data.headline_version);
  const trust = data.update_public_keys;
  fields(trust, "active_key_id keys", "update_public_keys");
  check(trust.active_key_id === ACTIVE_KEY_ID && JSON.stringify(trust.keys) === JSON.stringify(TRUSTED_PUBLIC_KEYS),
    "distribution.json: untrusted update_public_keys");
  fields(data.fallback_release, "version tag", "fallback_release");
  checkTag(data.fallback_release);
  const legacy = data.legacy_channel;
  fields(legacy, "path checksum_path version tag key_id", "legacy_channel");
  checkTag(legacy);
  matchFields(legacy, { path: "channels/stable.json", checksum_path: "SHA256SUMS.txt" }, "legacy_channel");
  check(typeof legacy.key_id === "string" && Object.hasOwn(TRUSTED_PUBLIC_KEYS, legacy.key_id), "Invalid legacy key_id");
  fields(data.platforms, "macos windows", "platforms");
  for (const [name, id] of Object.entries(PLATFORMS)) {
    const mac = name === "macos";
    const platform = data.platforms[name];
    fields(platform, "platform_id display_name channel_path appcast_path checksum_path featured signed_channel", name);
    matchFields(platform, {
      platform_id: id, display_name: mac ? "macOS 13+ · Apple Silicon" : "Windows 10 / 11 · x64",
      channel_path: `channels/stable-${name}.json`, appcast_path: `appcasts/${name}/stable.xml`,
      checksum_path: `SHA256SUMS-${name}.txt`,
    }, name);
    const { featured, signed_channel: signed } = platform;
    fields(featured, PACKAGE_FIELDS + " signed_update highlights_zh", name + ".featured");
    fields(signed, PACKAGE_FIELDS + " published_at minimum_supported_version mandatory key_id informational_below_version"
      + " manual_migration_through minimum_system_version hardware_requirements", name + ".signed_channel");
    for (const item of [featured, signed]) {
      checkTag(item);
      checkArtifact(name, item);
      check(mac || item.build === null, "Invalid Windows build");
      const filename = mac ? `BattMetric-${item.version}-macOS-arm64.dmg` : `BattMetric-Setup-${item.version}-x64.exe`;
      check(item.artifact_name === filename, `${name}: invalid artifact_name`);
    }
    check(typeof featured.highlights_zh === "string" && (mac || !featured.highlights_zh), "Invalid highlights_zh");
    check(typeof featured.signed_update === "boolean", "Invalid signed_update");
    if (featured.signed_update) {
      for (const key of PACKAGE_FIELDS.split(" ")) {
        check(featured[key] === signed[key], `${name}: featured and signed_channel disagree on ${key}`);
      }
    }
    checkRelease(signed);
    matchFields(signed, {
      key_id: ACTIVE_KEY_ID, minimum_system_version: mac ? "13.0.0" : null, hardware_requirements: mac ? "arm64" : null,
    }, name + ".signed_channel");
    const { informational_below_version: below, manual_migration_through: through } = signed;
    if (below !== null || through !== null) check(mac && compareVersions(through, below) < 0, "Invalid migration versions");
  }
}

function parseJSON(text, file) {
  // Count members before and after parsing so duplicate keys cannot silently disappear.
  let members = 0;
  const result = JSON.parse(text, (key, value, context) => {
    if (typeof value === "number") {
      check(Number.isSafeInteger(value) && context.source === String(value), `${file}: invalid integer ${key}`);
    }
    if (value && typeof value === "object" && !Array.isArray(value)) members += Object.keys(value).length;
    return value;
  });
  const separators = text.replace(/"(?:[^"\\]|\\.)*"/g, "").split(":").length - 1;
  check(members === separators, `${file}: duplicate JSON field`);
  return result;
}

function canonicalJSON(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJSON).join(",") + "]";
  if (value !== null && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => canonicalJSON(key) + ":" + canonicalJSON(value[key])).join(",") + "}";
  }
  return JSON.stringify(value).replace(/[\x7f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

function signature(value, encoding, label) {
  const bytes = typeof value === "string" && Buffer.from(value, encoding);
  check(bytes.length === 64 && bytes.toString(encoding) === value, `${label}: invalid ${encoding} Ed25519 signature`);
  return bytes;
}

async function verifyChannel(envelope, file, names, keyId) {
  fields(envelope, "manifest key_id signature", file);
  check(envelope.key_id === keyId, `${file}: key_id mismatch`);
  const { manifest } = envelope;
  fields(manifest, "schema product version channel published_at minimum_supported_version release_notes_url mandatory artifacts", file);
  matchFields(manifest, { schema: 1, product: "battmetric", channel: "stable" }, file);
  checkRelease(manifest);
  const { artifacts, release_notes_url: notes } = manifest;
  check(typeof notes === "string" && notes.startsWith(RELEASES + "/tag/"), `${file}: invalid release_notes_url`);
  const tag = notes.slice((RELEASES + "/tag/").length);
  checkTag({ version: manifest.version, tag });
  check(Array.isArray(artifacts) && artifacts.length === names.length, `${file}: invalid artifacts`);
  for (const [i, name] of names.entries()) {
    const item = artifacts[i];
    fields(item, "platform url sha256 bytes signature platform_signature notarized", file);
    checkArtifact(name, item);
    check(item.platform === PLATFORMS[name], `${file}: unexpected platform or order`);
    const filename = typeof item.url === "string" && path.posix.basename(item.url);
    check(filename && /^[\w.-]+$/.test(filename) && item.url === `${RELEASES}/download/${tag}/${filename}`,
      `${file}: invalid artifact URL`);
    signature(item.signature, "base64", `${file} ${name} artifact`);
  }
  const key = await subtle.importKey("raw", Buffer.from(TRUSTED_PUBLIC_KEYS[keyId], "base64url"), "Ed25519", false, ["verify"]);
  const sig = signature(envelope.signature, "base64url", file);
  check(await subtle.verify("Ed25519", key, sig, Buffer.from(canonicalJSON(manifest))), `${file}: Ed25519 signature mismatch`);
  return manifest;
}

// Parse the appcast subset only. No DTDs, entities, mixed content or processing instructions.
function parseAppcast(xml, file) {
  let offset = 0;
  function take(pattern) {
    const match = pattern.exec(xml.slice(offset));
    check(match, `${file}: malformed XML at offset ${offset}`);
    offset += match[0].length;
    return match;
  }
  take(/^<\?xml[ \t\r\n]+version=(['"])1\.0\1[ \t\r\n]+encoding=(['"])utf-8\2[ \t\r\n]*\?>[ \t\r\n]*/);
  function element() {
    const [, tag] = take(/^<([a-zA-Z][\w:.-]*)/);
    const attrs = {};
    const children = {};
    while (true) {
      const space = take(/^[ \t\r\n]*/)[0];
      if (xml.startsWith("/>", offset) || xml[offset] === ">") break;
      check(space, `${file}: missing space before XML attribute`);
      const [, name, , value] = take(/^([a-zA-Z][\w:.-]*)[ \t\r\n]*=[ \t\r\n]*(["'])((?:(?!\2)[^<&])*)\2/);
      check(!Object.hasOwn(attrs, name), `${file}: duplicate attribute ${name}`);
      attrs[name] = value;
    }
    const empty = take(/^(\/?)>/)[1];
    if (empty) return { tag, attrs, children, text: "" };
    let text = take(/^[^<&]*/)[0];
    while (!xml.startsWith("</", offset)) {
      check(/^[ \t\r\n]*$/.test(text), `${file}: unexpected text in ${tag}`);
      text = "";
      const child = element();
      check(!Object.hasOwn(children, child.tag), `${file}: duplicate ${child.tag}`);
      children[child.tag] = child;
      take(/^[ \t\r\n]*/);
    }
    check(take(/^<\/([\w:.-]+)[ \t\r\n]*>/)[1] === tag, `${file}: mismatched closing tag for ${tag}`);
    return { tag, attrs, children, text };
  }
  const root = element();
  take(/^[ \t\r\n]*$/);
  return root;
}

function verifyAppcast(xml, platform, manifest) {
  const { appcast_path: file, signed_channel: signed, platform_id: id } = platform;
  const artifact = manifest.artifacts[0];
  const notes = manifest.release_notes_url;
  const build = id === PLATFORMS.macos ? /-b(\d+)$/.exec(notes)?.[1] ?? null : null;
  check(build === signed.build, `${file}: signed build mismatch`);
  const item = {
    title: `BattMetric ${manifest.version}`,
    "sparkle:version": build ?? manifest.version,
    "sparkle:shortVersionString": manifest.version,
    "sparkle:releaseNotesLink": notes,
    pubDate: timestamp(manifest.published_at).toUTCString(),
    enclosure: "",
  };
  if (signed.minimum_system_version) {
    item["sparkle:minimumSystemVersion"] = signed.minimum_system_version;
    item["sparkle:hardwareRequirements"] = signed.hardware_requirements;
  }
  if (signed.informational_below_version) {
    item.link = notes;
    item["sparkle:informationalUpdate"] = { "sparkle:belowVersion": signed.informational_below_version };
  }
  if (manifest.mandatory) item["sparkle:criticalUpdate"] = "";
  const attributes = {
    rss: { version: "2.0", "xmlns:sparkle": "http://www.andymatuschak.org/xml-namespaces/sparkle" },
    enclosure: {
      url: artifact.url, length: String(artifact.bytes), type: "application/octet-stream",
      "sparkle:edSignature": artifact.signature,
    },
  };
  function compare(node, expected) {
    const label = `${file}: ${node.tag}`;
    const attrs = attributes[node.tag] ?? {};
    matchFields(node.attrs, attrs, label);
    check(Object.keys(node.attrs).length === Object.keys(attrs).length, `${label} unexpected attributes`);
    const leaf = typeof expected === "string";
    check(node.text === (leaf ? expected : ""), `${label} mismatch`);
    const children = leaf ? {} : expected;
    check(isDeepStrictEqual(Object.keys(node.children).sort(), Object.keys(children).sort()), `${label} unexpected or missing elements`);
    for (const [tag, child] of Object.entries(children)) compare(node.children[tag], child);
  }
  const root = parseAppcast(xml, file);
  check(root.tag === "rss", `${file}: expected rss`);
  compare(root, { channel: {
    title: `BattMetric ${id} stable updates`, link: "https://battmetric.com/download",
    description: "Signed BattMetric stable releases", language: "zh-CN", item,
  } });
}

function verifyChecksums(read, file, manifest) {
  const expected = manifest.artifacts.map(a => `${a.sha256}  ${path.posix.basename(a.url)}\n`).join("");
  check(read(file) === expected, `${file}: checksum list differs from signed channel`);
}

function download(item) {
  return `${RELEASES}/download/${item.tag}/${item.artifact_name}`;
}

function verifyRecord(record, manifest, label) {
  matchFields(manifest, { version: record.version, release_notes_url: `${RELEASES}/tag/${record.tag}` }, label);
  if (!record.artifact_name) return; // The legacy record describes both platforms.
  matchFields(manifest, {
    published_at: record.published_at, minimum_supported_version: record.minimum_supported_version, mandatory: record.mandatory,
  }, label);
  matchFields(manifest.artifacts[0], {
    url: download(record), sha256: record.sha256, bytes: record.bytes,
    platform_signature: record.platform_signature, notarized: record.notarized,
  }, label);
}

function formatBytes(bytes) {
  if (bytes < 1000) return `${bytes} B`;
  const unit = bytes < 1e6 ? 1 : bytes < 1e9 ? 2 : 3;
  // Round decimal tenths half up, including exact ties.
  const scale = 1000n ** BigInt(unit);
  const tenths = (BigInt(bytes) * 10n + scale / 2n) / scale;
  return `${tenths / 10n}.${tenths % 10n} ${["B", "KB", "MB", "GB"][unit]}`;
}

function trustText(item) {
  switch (item.platform_signature) {
    case "developer-id": return item.notarized
      ? ["已通过 Apple Developer ID 签名与公证", "signed with an Apple Developer ID and notarized by Apple"]
      : ["已通过 Apple Developer ID 签名，未公证", "signed with an Apple Developer ID but not notarized"];
    case "ad-hoc": return ["使用 ad-hoc 签名，未公证", "ad-hoc signed and not notarized"];
    case "authenticode": return ["已通过 Authenticode 签名", "Authenticode-signed"];
    case "unsigned": return ["未提供 Authenticode 签名，系统可能显示未知发布者", "not Authenticode-signed"];
  }
}

function description(data) {
  const { macos, windows } = data.platforms;
  const m = macos.featured, w = windows.featured;
  const macLabel = `macOS ${m.version}` + (m.build ? ` build ${m.build}` : "");
  let winLabel = w.revision ? `${w.revision} 修订版` : w.version;
  if (w.revision && w.version !== data.headline_version) winLabel = `${w.version} · ${winLabel}`;
  let summary = `${macLabel} ${trustText(m)[0]}`;
  if (m.highlights_zh) summary += "，" + m.highlights_zh;
  summary += `；Windows ${w.signed_update ? "提供" : "保持"} ${winLabel}。两平台均支持中英文。`;

  let english = `${macLabel} is ${trustText(m)[1]}`;
  let notice;
  if (m.signed_update) {
    notice = `${macLabel} 提供独立更新签名，使用当前更新密钥的旧 Mac 版本可通过 Sparkle 检查更新`;
    english += ", provides an independent update signature, and can be updated via Sparkle "
      + "from older Mac versions that use the current update key";
  } else {
    const channel = macos.signed_channel.version;
    notice = `${macLabel} 需手动安装，macOS 频道仍为 ${channel}`;
    english += ` and requires manual installation; its update channel stays at ${channel}`;
  }
  const through = macos.signed_channel.manual_migration_through;
  if (through) {
    notice += `；macOS ${through} 及更早版本需手动安装一次`;
    english += `; macOS ${through} and earlier require a one-time manual install`;
  }
  const channel = windows.signed_channel.version;
  english += ". Windows " + (w.revision ? `revision ${w.revision}` : w.version);
  if (w.signed_update) {
    notice += `。Windows ${winLabel} 提供独立更新签名，自动更新频道为 ${channel}。`;
    english += ` is ${trustText(w)[1]} and provides an independent update signature on channel ${channel}.`;
  } else {
    notice += `。Windows 频道仍为 ${channel}，旧 Windows ${w.version} 用户需手动安装 Windows`;
    notice += w.revision ? " 修订版。" : " 安装包。";
    english += ` remains a manual release and is ${trustText(w)[1]}; its update channel stays at ${channel}, `
      + `and existing Windows ${w.version} installations require a manual reinstall of the matching `
      + (w.revision ? "revision." : "version.");
  }
  return { summary, notice, english };
}

function packageLabel(name, item) {
  if (name === "macos" && item.build) return `${item.version} · build ${item.build}`;
  return item.version + (item.revision ? ` · ${item.revision} 修订版` : "");
}

function escape(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#x27;");
}

function manualHTML(data, { summary, notice }) {
  const { macos, windows } = data.platforms;
  const macTag = macos.featured.tag, winTag = windows.featured.tag;
  const fallback = data.fallback_release;
  let cards = "";
  for (const name of ["windows", "macos"]) {
    const { featured: item, display_name } = data.platforms[name];
    const meta = `${packageLabel(name, item)} · ${formatBytes(item.bytes)} · 中英文切换`;
    const trust = trustText(item)[0] + (name === "macos" ? "；不适用于 Intel Mac。" : "。");
    cards += '<article class="card download-card"><div>'
      + `<h3>${escape(display_name)}</h3><p class="download-meta">${escape(meta)}</p>`
      + `<p>${escape(trust)}</p><p class="checksum">SHA-256 ${item.sha256}</p></div>`
      + `<a class="button" href="${download(item)}">下载安装包 / Download</a></article>`;
  }
  return '<section aria-labelledby="manual-title">'
    + `<h2 id="manual-title">最新手动安装版：${data.headline_version}</h2>`
    + `<p>${escape(summary)}</p><p class="notice">${escape(notice)}</p>${cards}`
    + `<p><a href="${RELEASES}/tag/${macTag}">macOS 发行说明</a> · `
    + `<a href="${RELEASES}/download/${macTag}/${macos.checksum_path}">macOS 校验表</a> · `
    + `<a href="${RELEASES}/tag/${winTag}">Windows 发行说明与校验</a> · `
    + `<a href="${RELEASES}/tag/${fallback.tag}">${fallback.version} 回退版本</a></p></section>`;
}

function publicHTML(version, manual, english) {
  return "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>BattMetric "
    + escape(version)
    + " · 官方下载</title><meta name=\"description\" content=\"BattMetric "
    + escape(version)
    + " Windows 和 macOS 安装包、中英文切换与 SHA-256 校验。\"><style>:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f3f6f9;color:#172c40;font:16px/1.7 system-ui,-apple-system,sans-serif}header,main,footer{max-width:1040px;margin:auto;padding:24px}.brand{font-weight:750;letter-spacing:.03em;color:#175b93;text-decoration:none}h1{font-size:clamp(32px,6vw,52px);margin:14px 0 4px}h2{font-size:25px}h3{margin-top:0}a{color:#175b93}.card{background:#fff;padding:26px;border:1px solid #d7e1e9;border-radius:12px;margin:18px 0}.download-card{display:flex;align-items:center;justify-content:space-between;gap:24px}.download-card>div{min-width:0}.button{display:inline-block;background:#175b93;color:#fff;padding:12px 20px;text-decoration:none;border-radius:7px;white-space:nowrap}.button:hover{background:#103f68}.checksum{font:12px/1.7 ui-monospace,monospace;overflow-wrap:anywhere;color:#526476}.notice{padding:16px;border-left:4px solid #b77918;background:#fff7e8}.download-meta,footer{color:#526476}footer{font-size:14px}@media(max-width:700px){.download-card{display:block}.button{margin-top:12px}header,main,footer{padding:18px}}</style></head><body><header><a class=\"brand\" href=\"https://battmetric.com\">BATTMETRIC</a></header><main><h1>电化学数据分析，从这里开始。</h1><p>Windows 与 macOS 安装包 · Chinese / English</p>"
    + manual
    + "<section class=\"card\"><h2>安装与校验</h2><p>下载后将 SHA-256 与上方及发行附件对照。不要只凭文件名判断版本；本页链接分别固定到对应平台的日期修订版。升级前保留项目和设置备份。</p><p lang=\"en\">Download the installer for your operating system and compare its SHA-256 checksum. "
    + escape(english)
    + "</p><p><a href=\"https://github.com/battmetric/battmetric-public/issues\">反馈问题 / Support</a> · <a href=\"https://battmetric.com\">产品官网</a></p></section></main><footer>BattMetric · 组织公开下载页 · 专有软件，遵循发行许可条款。请勿在公开反馈中提交实验原始数据或授权密钥。</footer></body></html>";
}

function readmeBlock(data, { summary, notice }) {
  const fallback = data.fallback_release;
  const lines = [
    "<!-- distribution:releases:start -->", summary, "", notice, "",
    "| 平台 | 版本与构建或修订 | 大小 | SHA-256 | 平台签名与公证 | 自动更新频道 | 下载与发行说明 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const [name, label] of [["macos", "macOS Apple Silicon"], ["windows", "Windows x64"]]) {
    const { featured, signed_channel: signed } = data.platforms[name];
    const rows = [["主推版", featured]];
    if (!featured.signed_update) rows.push(["签名频道版", signed]);
    for (const [role, item] of rows) {
      const update = item.signed_update === false ? "仅手动下载" : `${signed.version}（Ed25519）`;
      const notes = item.tag === fallback.tag ? "发行说明与回退包" : "发行说明";
      lines.push(`| ${label} ${role} | ${packageLabel(name, item)} | ${formatBytes(item.bytes)} | `
        + `\`${item.sha256}\` | ${trustText(item)[0]} | ${update} | `
        + `[下载](${download(item)}) · [${notes}](${RELEASES}/tag/${item.tag}) |`);
    }
  }
  lines.push("", `旧发行资产与 [${fallback.version} 回退包](${RELEASES}/tag/${fallback.tag})保留。`,
    "<!-- distribution:releases:end -->");
  return lines.join("\n");
}

function verifyDocs(data, read) {
  const copy = description(data);
  const html = read("docs/index.html");
  check(html.startsWith('<!doctype html><html lang="zh-CN">') && html.includes('<p lang="en">') && html.endsWith("</html>"),
    "docs/index.html: invalid document or language markers");
  check(html === publicHTML(data.headline_version, manualHTML(data, copy), copy.english),
    "docs/index.html: bilingual download page differs from distribution.json");
  const readme = read("README.md");
  check(readme.split("<!-- distribution:releases:start -->").length === 2
    && readme.split("<!-- distribution:releases:end -->").length === 2
    && readme.includes(readmeBlock(data, copy)), "README.md: release block differs from distribution.json");
}

async function main(args) {
  check(!args.length || (args.length === 2 && args[0] === "--root" && args[1]), "Usage: verify-public.mjs [--root <dir>]");
  const root = args.length ? path.resolve(args[1]) : path.resolve(import.meta.dirname, "../..");
  verifyFiles(root);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const read = file => decoder.decode(readFileSync(path.join(root, file)));
  const readJSON = file => parseJSON(read(file), file);
  const data = readJSON("distribution.json");
  verifyDistribution(data);

  const legacy = data.legacy_channel;
  const names = Object.keys(PLATFORMS);
  const manifests = {};
  for (const name of names) {
    const file = data.platforms[name].channel_path;
    manifests[name] = await verifyChannel(readJSON(file), file, [name], ACTIVE_KEY_ID);
  }
  const archive = await verifyChannel(readJSON(legacy.path), legacy.path, names, legacy.key_id);
  for (const name of names) {
    const platform = data.platforms[name];
    verifyAppcast(read(platform.appcast_path), platform, manifests[name]);
  }
  for (const name of names) verifyChecksums(read, data.platforms[name].checksum_path, manifests[name]);
  verifyChecksums(read, legacy.checksum_path, archive);
  for (const name of names) verifyRecord(data.platforms[name].signed_channel, manifests[name], name + ".signed_channel");
  verifyRecord(legacy, archive, "legacy_channel");
  verifyDocs(data, read);
  console.log("Verified 17 public files, 3 Ed25519 channels, 2 appcasts, checksums and release documentation.");
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
