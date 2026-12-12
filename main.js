"ui";
// Săn Deal — canh 1 sản phẩm trong danh sách live TikTok Shop, đủ điều kiện thì mua.
// Chỉ thao tác giao diện như người bấm. Dừng khi đã sang app MoMo (người dùng tự xác nhận).
var VERSION = "0.7.2";
var TIKTOK = ["com.ss.android.ugc.trill", "com.zhiliaoapp.musically"];
var MOMO = "com.mservice.momotransfer";
var DIR = context.getFilesDir().getAbsolutePath() + "/sandeal/diag/";
var POLL_MS = 30;
var store = storages.create("san_deal");
var W = device.width, H = device.height;

// Chỉ tìm trong cửa sổ TikTok: mặc định AutoX đọc "cửa sổ đang hoạt động", trên Android 17
// cửa sổ đó có thể là app Săn Deal / nút nổi thay vì TikTok.
function winPkg(w) {
    try { var r = w.getRoot(); return r ? String(r.getPackageName()) : ""; } catch (e) { return ""; }
}
try {
    auto.setWindowFilter(function (w) { return TIKTOK.indexOf(winPkg(w)) >= 0; });
} catch (e) { log("setWindowFilter lỗi: " + e); }

ui.layout(
    <scroll>
        <vertical padding="16">
            <text text="Săn Deal TikTok" textSize="22sp" textStyle="bold"/>
            <text id="ver" textSize="12sp" textColor="#888888"/>
            <text text="Số thứ tự sản phẩm trong danh sách" marginTop="12"/>
            <input id="idx" inputType="number" hint="vd 57"/>
            <text text="Giá tối đa (đồng) — để trống nếu không dùng giá" marginTop="8"/>
            <input id="price" inputType="number" hint="vd 150000"/>
            <text text="Điều kiện mua" marginTop="8"/>
            <radiogroup id="mode">
                <radio id="m_any" text="1 trong 2: nút Mua sáng HOẶC giá ≤ X"/>
                <radio id="m_btn" text="Chỉ cần nút Mua sáng"/>
                <radio id="m_price" text="Chỉ cần giá ≤ X"/>
                <radio id="m_both" text="Cả hai: nút sáng VÀ giá ≤ X"/>
            </radiogroup>
            <checkbox id="dry" text="CHẠY THỬ: làm hết nhưng KHÔNG bấm Đặt hàng"/>
            <button id="start" text="BẮT ĐẦU CANH" marginTop="12"/>
            <button id="fast" text="⚡ CHỈ THANH TOÁN NHANH (tôi tự vào trang thanh toán)"/>
            <text text="Tự bình luận trong live (mỗi dòng 1 câu, gửi xoay vòng)" marginTop="16" textStyle="bold"/>
            <input id="cmts" hint="vd: Chốt đơn ↵ Shop ơi lên deal đi ↵ Còn hàng không shop" lines="3"/>
            <text text="Mỗi bao nhiêu giây gửi 1 lần (tối thiểu 0.5)"/>
            <input id="every" inputType="numberDecimal" hint="1"/>
            <button id="cmt" text="💬 TỰ BÌNH LUẬN (mở live rồi bấm)"/>
            <button id="diag" text="Chẩn đoán màn hình (gửi qua Telegram cho Claude)"/>
            <text id="perm" textSize="13sp" textColor="#cc0000" marginTop="8"/>
            <text textSize="12sp" textColor="#888888" marginTop="12"
                text="Cách dùng: mở live → mở danh sách sản phẩm → quay lại đây nhập số → Bắt đầu → chuyển sang TikTok. Nút nổi DỪNG để dừng."/>
        </vertical>
    </scroll>
);

// ---------- cài đặt ----------
ui.ver.setText("Phiên bản " + VERSION);
ui.idx.setText(store.get("idx", ""));
ui.price.setText(store.get("price", ""));
ui[store.get("mode", "m_any")].checked = true;
ui.dry.checked = store.get("dry", true);
ui.cmts.setText(store.get("cmts", ""));
ui.every.setText(store.get("every", "1"));

function checkPerm() {
    var msg = [];
    if (!auto.service) msg.push("• Chưa bật Trợ năng cho app (bấm Bắt đầu để mở cài đặt)");
    if (!floaty.checkPermission()) msg.push("• Chưa cho phép hiển thị trên ứng dụng khác");
    ui.perm.setText(msg.join("\n"));
    return msg.length == 0;
}
checkPerm();
ui.emitter.on("resume", checkPerm);

function getMode() {
    var ids = ["m_any", "m_btn", "m_price", "m_both"];
    for (var i = 0; i < ids.length; i++) if (ui[ids[i]].checked) return ids[i];
    return "m_any";
}

// Chế độ nhanh: bạn tự vào trang thanh toán; app chỉ đổi MoMo/COD + Đặt hàng khi giá ≤ giá tối đa.
ui.fast.click(function () {
    if (running) { toast("Đang chạy — bấm DỪNG trước khi chạy chế độ khác"); return; }
    if (!auto.service) { app.startActivity({ action: "android.settings.ACCESSIBILITY_SETTINGS" }); return; }
    if (!floaty.checkPermission()) { floaty.requestPermission(); return; }
    var cfg = {
        price: parseInt(String(ui.price.getText()).replace(/\D/g, "")) || 0,
        dry: ui.dry.checked, fast: true
    };
    store.put("price", cfg.price ? String(cfg.price) : ""); store.put("dry", cfg.dry);
    threads.start(function () {
        try { fastPay(cfg); }
        catch (e) { status("LỖI: " + e); toast("LỖI: " + e); running = false; }
    });
});

ui.cmt.click(function () {
    if (running) { toast("Đang chạy — bấm DỪNG trước khi chạy chế độ khác"); return; }
    if (!auto.service) { app.startActivity({ action: "android.settings.ACCESSIBILITY_SETTINGS" }); return; }
    if (!floaty.checkPermission()) { floaty.requestPermission(); return; }
    var msgs = String(ui.cmts.getText()).split(/\n/).map(function (x) { return x.trim(); }).filter(function (x) { return x; });
    if (!msgs.length) { toast("Nhập ít nhất 1 câu bình luận"); return; }
    var every = parseFloat(String(ui.every.getText()).replace(",", ".")) || 1;
    if (every < 0.5) every = 0.5;
    store.put("cmts", msgs.join("\n")); store.put("every", String(every));
    threads.start(function () {
        try { commentLoop({ msgs: msgs, every: Math.round(every * 1000) }); }
        catch (e) { status("LỖI: " + e); toast("LỖI: " + e); running = false; }
    });
});

ui.start.click(function () {
    if (running) { toast("Đang chạy — bấm DỪNG trước khi chạy chế độ khác"); return; }
    if (!auto.service) { app.startActivity({ action: "android.settings.ACCESSIBILITY_SETTINGS" }); return; }
    if (!floaty.checkPermission()) { floaty.requestPermission(); return; }
    var cfg = {
        idx: parseInt(String(ui.idx.getText())),
        price: parseInt(String(ui.price.getText()).replace(/\D/g, "")) || 0,
        mode: getMode(),
        dry: ui.dry.checked
    };
    if (!(cfg.idx > 0)) { toast("Nhập số thứ tự sản phẩm"); return; }
    if ((cfg.mode == "m_price" || cfg.mode == "m_both") && !cfg.price) { toast("Chế độ này cần nhập giá"); return; }
    store.put("idx", String(cfg.idx)); store.put("price", cfg.price ? String(cfg.price) : "");
    store.put("mode", cfg.mode); store.put("dry", cfg.dry);
    threads.start(function () {
        try { hunt(cfg); }
        catch (e) {
            var m = String(e);
            if (/mlkit|UnsatisfiedLink|ocr/i.test(m)) m = "Thiếu bộ đọc chữ — hãy cài APK Săn Deal 1.1.0 mới. (" + m + ")";
            status("LỖI: " + m); toast("LỖI: " + m); running = false;
        }
    });
});

// Chẩn đoán bằng nút nổi: bạn mở TikTok tới đúng màn hình rồi tự bấm "ĐỌC" -> không phải canh giờ
var dw = null;
ui.diag.click(function () {
    if (!auto.service) { app.startActivity({ action: "android.settings.ACCESSIBILITY_SETTINGS" }); return; }
    if (!floaty.checkPermission()) { floaty.requestPermission(); return; }
    if (dw) return;
    var n = 0;
    dw = floaty.window(
        <vertical bg="#dd1565c0" padding="6">
            <text id="dtxt" textColor="#ffffff" textSize="12sp" text="Mở TikTok tới màn hình cần đọc rồi bấm ĐỌC" w="200"/>
            <horizontal>
                <button id="btnRead" text="ĐỌC" w="90" h="44"/>
                <button id="btnClose" text="ĐÓNG" w="90" h="44"/>
            </horizontal>
        </vertical>
    );
    dw.setPosition(30, Math.round(H * 0.08));
    dw.btnRead.click(function () {
        n++;
        var label = "man" + n;
        dw.dtxt.setText("Đang đọc " + label + "...");
        threads.start(function () {
            var txt = diagDump(label);
            ui.run(function () { if (dw) dw.dtxt.setText("Đã đọc " + label + " (" + txt.length + " ký tự). Chọn Telegram để gửi."); });
        });
    });
    dw.btnClose.click(function () { dw.close(); dw = null; });
    toast("Mở TikTok rồi bấm nút ĐỌC màu xanh");
});

// ---------- tiện ích ----------
var running = false, fw = null;

var _stT = 0;
function status(s) {
    var t = Date.now();
    if (t - _stT < 250 && /ms\/vòng/.test(s)) return;   // dòng trạng thái lúc canh đổi liên tục -> tối đa 4 lần/giây
    _stT = t;
    log(s);
    var w = fw;
    if (w) ui.run(function () { try { w.ftxt.setText(s); } catch (e) {} });
}
function clean(s) { return s ? String(s).replace(/[\r\n\t]+/g, " ") : ""; }
function waitFor(fn, ms) {
    var t = Date.now();
    while (running && Date.now() - t < ms) { var r = fn(); if (r) return r; sleep(30); }
    return null;
}
function tap(n) {
    if (!running) return false;
    // bấm node: ưu tiên chính nó/cha có thể bấm, không được thì bấm theo tọa độ
    var p = n, k = 0;
    while (p && k < 5) { if (p.clickable() && p.click()) return true; p = p.parent(); k++; }
    var b = n.bounds();
    return click(b.centerX(), b.centerY());
}
// currentPackage() = app của sự kiện Trợ năng MỚI NHẤT. Nút nổi của chính Săn Deal (đổi chữ liên tục),
// thanh hệ thống, bàn phím cũng phát sự kiện -> trước bị tưởng "ngoài TikTok". Bỏ qua các gói đó.
var _fgPkg = "", SELF = String(context.getPackageName());
function fgPkg() {
    var p = String(currentPackage() || "");
    if (p && p != SELF && p != "null" && !/systemui|inputmethod|honeyboard|keyboard|gboard|launcher.*overlay/i.test(p)) _fgPkg = p;
    return _fgPkg;
}
function inTikTok() { return TIKTOK.indexOf(fgPkg()) >= 0; }

// ---------- chụp màn hình + đọc chữ trên ảnh (ML Kit OCR) ----------
// TikTok không cho Trợ năng đọc danh sách sản phẩm, nên đọc bằng ảnh chụp màn hình.
var capOK = false, _rec = null;
function ensureCapture() {
    if (!capOK) capOK = requestScreenCapture();
    return capOK;
}
function shot() {
    try { return captureScreen(); }
    catch (e) {
        // phiên chụp màn hình bị Android ngắt (vd sau khi chẩn đoán) -> xin lại 1 lần
        if (/not available|ScreenCapturer/i.test(String(e))) {
            capOK = false;
            status("Phiên chụp màn hình đã tắt — bấm cho phép lại (Toàn màn hình)");
            if (ensureCapture()) { sleep(300); return captureScreen(); }
        }
        throw e;
    }
}

function ocrBitmap(bmp, ox, oy, sc) {
    sc = sc || 1;
    if (!_rec) _rec = com.google.mlkit.vision.text.TextRecognition.getClient(
        com.google.mlkit.vision.text.latin.TextRecognizerOptions.DEFAULT_OPTIONS);
    var res = com.google.android.gms.tasks.Tasks.await(
        _rec.process(com.google.mlkit.vision.common.InputImage.fromBitmap(bmp, 0)));
    var out = [], blocks = res.getTextBlocks();
    for (var i = 0; i < blocks.size(); i++) {
        var lines = blocks.get(i).getLines();
        for (var j = 0; j < lines.size(); j++) {
            var ln = lines.get(j), b = ln.getBoundingBox();
            if (!b) continue;
            out.push({ t: String(ln.getText()), l: b.left / sc + ox, top: b.top / sc + oy, r: b.right / sc + ox, b: b.bottom / sc + oy });
        }
    }
    return out;
}
// đọc chữ trong 1 vùng; vùng lớn thì thu nhỏ còn 1/2 (chữ trên TikTok đủ to) để nhanh gấp ~3 lần
// cắt (và thu nhỏ) 1 vùng thành bitmap RIÊNG -> đọc được ở luồng khác dù ảnh chụp đã bị thay
function cropBmp(img, x, y, w, h, scale) {
    x = Math.max(0, Math.round(x)); y = Math.max(0, Math.round(y));
    w = Math.min(W - x, Math.round(w)); h = Math.min(H - y, Math.round(h));
    if (w < 10 || h < 10) return null;
    var sc = scale || (w * h > 200000 ? 0.5 : 1), src = img.getBitmap();
    var bmp = android.graphics.Bitmap.createBitmap(src, x, y, w, h), out = bmp;
    if (sc != 1) {
        out = android.graphics.Bitmap.createScaledBitmap(bmp, Math.round(w * sc), Math.round(h * sc), true);
        if (bmp !== src && bmp !== out) bmp.recycle();
    } else if (bmp === src) out = bmp.copy(bmp.getConfig(), false);
    return { bmp: out, x: x, y: y, sc: sc };
}
function ocrCrop(c) {
    try { return ocrBitmap(c.bmp, c.x, c.y, c.sc); }
    finally { c.bmp.recycle(); }
}
function ocrRegion(img, x, y, w, h, scale) {
    var c = cropBmp(img, x, y, w, h, scale);
    return c ? ocrCrop(c) : [];
}
// lần đọc đầu tiên của ML Kit rất chậm (nạp mô hình) -> chạy trước lúc chờ
function warmOcr() {
    try {
        var b = android.graphics.Bitmap.createBitmap(200, 60, android.graphics.Bitmap.Config.ARGB_8888);
        ocrBitmap(b, 0, 0, 1); b.recycle();
    } catch (e) { log("warm OCR: " + e); }
}
// bỏ dấu tiếng Việt để so chữ cho chắc
function plain(s) {
    s = String(java.text.Normalizer.normalize(String(s), java.text.Normalizer.Form.NFD));
    return s.replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
}
function findLine(lines, re) {
    for (var i = 0; i < lines.length; i++) if (re.test(plain(lines[i].t))) return lines[i];
    return null;
}
function tapXY(x, y) { if (!running) return false; return click(Math.round(x), Math.round(y)); }

// ---------- danh sách sản phẩm ----------
// Số thứ tự = ô số nhỏ ở góc trái trên ảnh sản phẩm
function badges(img) {
    var lines = ocrRegion(img, 0, H * 0.3, W * 0.3, H * 0.7, 1), out = [];  // giữ nguyên cỡ: số thứ tự nhỏ
    lines.forEach(function (ln) {
        var t = ln.t.replace(/\s/g, "");
        if (/^\d{1,3}$/.test(t) && ln.l < W * 0.15 && (ln.b - ln.top) < H * 0.04) out.push({ n: parseInt(t), top: ln.top });
    });
    return out.sort(function (a, b) { return a.top - b.top; });
}

function findRow(img, idx) {
    var bs = badges(img);
    // chiều cao 1 hàng = khoảng cách giữa 2 số liên tiếp (mặc định ~0.149 màn hình)
    var rowH = Math.round(H * 0.149);
    for (var k = 0; k + 1 < bs.length; k++) {
        if (bs[k + 1].n == bs[k].n + 1) { rowH = bs[k + 1].top - bs[k].top; break; }
    }
    var pad = Math.round(H * 0.012);
    for (var i = 0; i < bs.length; i++) {
        if (bs[i].n == idx) {
            var top = bs[i].top - pad;
            var bottom = (i + 1 < bs.length) ? bs[i + 1].top - Math.round(H * 0.015) : top + rowH - pad;
            return { top: top, bottom: Math.min(bottom, H - 5) };
        }
    }
    // món "Đặc sắc" (đang ghim) không hiện số -> suy ra từ số liền sau hoặc liền trước
    for (var j = 0; j < bs.length; j++) {
        if (bs[j].n == idx + 1) {
            var t1 = bs[j].top - rowH - pad;
            if (t1 >= H * LIST_TOP - pad * 3) return { top: Math.max(t1, Math.round(H * LIST_TOP)), bottom: bs[j].top - Math.round(H * 0.015), guessed: true };
        }
        if (bs[j].n == idx - 1) {
            var t2 = bs[j].top + rowH - pad;
            if (t2 + rowH * 0.6 <= H) return { top: t2, bottom: Math.min(t2 + rowH - pad, H - 5), guessed: true };
        }
    }
    return { visible: bs.map(function (x) { return x.n; }) };
}
function listScroller() {
    var best = null;
    scrollable(true).find().forEach(function (n) {
        var b = n.bounds();
        if (b.top > H * 0.4 && (!best || b.height() > best.bounds().height())) best = n;
    });
    return best;
}

// kéo danh sách một đoạn dy pixel (dy>0: xem phía dưới), giữ tay ở cuối để không trôi quán tính
function nudge(dy) {
    var x = Math.round(W * 0.5);
    var y1 = Math.round(dy > 0 ? H * 0.9 : H * 0.55);
    var y2 = Math.round(Math.max(H * 0.5, Math.min(H * 0.95, y1 - dy)));
    gesture(700, [x, y1], [x, Math.round((y1 + y2) / 2)], [x, y2], [x, y2], [x, y2]);
}

var LIST_TOP = 0.45; // dưới phần đầu bảng sản phẩm

// chỉ coi là đang ở danh sách sản phẩm khi bảng trượt dưới cùng đang mở
function listOpen() {
    return !!(a11y(descContains("Trang tính dưới cùng")) || a11y(descContains("Bottom sheet")) ||
              a11y(descContains("bottom sheet")));
}

var _lastVis = [];
function scrollTo(idx) {
    var lastDir = 0, flips = 0;
    for (var k = 0; k < 40 && running; k++) {
        if (!listOpen()) return null;
        var img = shot(), r = findRow(img, idx);
        if (r.top !== undefined) {
            // thấy rồi: đủ cả hàng, hoặc đã thấy nút Mua của hàng đó -> dừng luôn, khỏi kéo
            if (r.bottom <= H * 0.97 && r.top >= H * LIST_TOP) return r;
            var rb = { top: Math.max(r.top, Math.round(H * LIST_TOP)), bottom: Math.min(r.bottom, H - 5) };
            if (rb.bottom - rb.top > H * 0.05 && readButton(img, rb).has) return rb;
            if (r.bottom > H * 0.97) nudge(r.bottom - H * 0.8);
            else nudge(-(H * 0.6 - r.top));
            sleep(400);
            // kéo nhẹ 3 lần vẫn chưa gọn mà hàng vẫn thấy được nút -> chấp nhận
            if (++flips >= 3 && r.bottom <= H - 5) return r;
            continue;
        }
        var vis = r.visible || [];
        _lastVis = vis;
        if (!vis.length) return null;   // không thấy ô số nào -> chưa phải danh sách, không cuộn bừa
        var down = !(vis.length && Math.min.apply(null, vis) > idx);
        var gap = vis.length ? (down ? idx - Math.max.apply(null, vis) : Math.min.apply(null, vis) - idx) : 99;
        var dir = down ? 1 : -1;
        if (lastDir && dir != lastDir) flips++;
        lastDir = dir;
        if (gap <= 2 || flips >= 2) {
            // gần rồi (hoặc đang qua lại): kéo từng đoạn nhỏ
            nudge(dir * H * 0.25);
        } else {
            var sc = listScroller();
            var pages = vis.length >= 2 ? Math.max(1, Math.min(10, Math.floor(gap / vis.length))) : 1;
            for (var p = 0; p < pages && running; p++) {
                if (sc) { if (down) sc.scrollForward(); else sc.scrollBackward(); }
                else nudge(dir * H * 0.35);
                sleep(pages > 1 ? 180 : 0);
            }
        }
        sleep(400);
    }
    return null;
}

function isRedPx(c) { return colors.red(c) > 200 && colors.green(c) < 100 && colors.blue(c) < 140; }
function isDarkPx(c) { return colors.red(c) < 90 && colors.green(c) < 90 && colors.blue(c) < 90; }
// nút hết suất xám nhạt (#e0e0e0...), khác nền trắng 255
function isGreyPx(c) {
    var r = colors.red(c), g = colors.green(c), b = colors.blue(c);
    return r > 195 && r < 245 && Math.abs(r - g) < 12 && Math.abs(g - b) < 12;
}

// nút Mua nằm cột phải của hàng: đỏ = mua được, xám nhạt/đen = hết suất
function readButton(img, row) {
    var x = Math.round(W * 0.86), red = [], dark = [], grey = [];
    for (var y = row.top; y < row.bottom; y += 6) {
        var c = images.pixel(img, x, y);
        if (isRedPx(c)) red.push(y); else if (isGreyPx(c)) grey.push(y); else if (isDarkPx(c)) dark.push(y);
    }
    var mid = function (a) { return a[Math.floor(a.length / 2)]; };
    if (red.length >= 4) return { has: true, lit: true, x: x, y: mid(red) };
    if (grey.length >= 6) return { has: true, lit: false, x: x, y: mid(grey) };
    if (dark.length >= 8) return { has: true, lit: false, x: x, y: mid(dark) };  // nút đen đặc, chữ tiêu đề không đủ dày
    return { has: false, lit: false };
}

function parsePriceText(t) {
    // OCR hay nhầm 0->O/o, 1->l/I; số tiền dạng 807.700 / 807,700 / 807700
    var s = String(t).replace(/\s/g, "").replace(/(\d)[Oo]/g, "$10").replace(/[Oo](\d)/g, "0$1")
        .replace(/(\d)[lI|]/g, "$11").replace(/[lI|](\d)/g, "1$1");
    var m = s.match(/(\d{1,3}(?:[.,]\d{3})+)/) || s.match(/(\d{4,9})/);
    return m ? parseInt(m[1].replace(/\D/g, "")) : 0;
}
function readPrice(img, row) {
    var ps = [];
    ocrRegion(img, W * 0.28, row.top + (row.bottom - row.top) * 0.45, W * 0.32, (row.bottom - row.top) * 0.55).forEach(function (ln) {
        var p = parsePriceText(ln.t);
        if (p >= 1000) ps.push(p);
    });
    return ps.length ? Math.min.apply(null, ps) : 0; // giá gạch luôn cao hơn giá bán
}

function shouldBuy(st, cfg) {
    var okPrice = cfg.price > 0 && st.price > 0 && st.price <= cfg.price;
    if (cfg.mode == "m_btn") return st.lit;
    if (cfg.mode == "m_price") return st.has && okPrice;
    if (cfg.mode == "m_both") return st.lit && okPrice;
    return st.lit || (st.has && okPrice); // m_any
}

// ---------- trang đặt hàng (chỉ đọc bằng ảnh: tra cây Trợ năng của TikTok rất chậm) ----------
function a11y(sel) { try { return sel.findOnce(); } catch (e) { return null; } }
function ocrFind(re, x, y, w, h) { return findLine(ocrRegion(shot(), x, y, w, h), re); }
function tapLine(ln) { tapXY((ln.l + ln.r) / 2, (ln.top + ln.b) / 2); }
function fling(up) {
    // vuốt nhanh để trang trôi xuống cuối (phần thanh toán nằm cuối trang) / lên đầu (phần giá)
    // bắt đầu vuốt ở 0.62H: thanh dưới cùng (Tổng + nút, có khi thêm băng "Nhận ...đ thưởng") cao tới ~0.79H
    // và KHÔNG cuộn được -> trước vuốt từ 0.8H rơi trúng thanh đó nên trang đứng yên. Cột 0.8W: tránh nút nổi.
    if (up) swipe(W * 0.8, H * 0.62, W * 0.8, H * 0.12, 130);
    else swipe(W * 0.8, H * 0.3, W * 0.8, H * 0.75, 130);
}

// nút dưới cùng (Kích hoạt / Đặt hàng) màu đỏ: kiểm pixel trước (≈1ms), có đỏ mới OCR -> vòng chờ rất nhẹ
function bottomRed(img) {
    var x = Math.round(W * 0.5), n = 0;
    for (var y = Math.round(H * 0.88); y < H * 0.99; y += 8) if (isRedPx(images.pixel(img, x, y))) n++;
    return n >= 3;
}
function isCheckout(img) {
    if (!bottomRed(img)) return false;
    var bl = ocrRegion(img, 0, H * 0.84, W, H * 0.14);
    return !!(findLine(bl, /kich hoat|dat hang/) && findLine(bl, /tong/));
}
// thanh tiêu đề trắng bị phủ tối = đang có hộp thoại
function dimmed(img) {
    var c = images.pixel(img, Math.round(W * 0.93), Math.round(H * 0.08));
    return colors.red(c) < 190 && colors.green(c) < 190 && colors.blue(c) < 190;
}

// Chế độ canh: sau khi bấm Mua trong danh sách, chờ trang thanh toán (bảng phân loại -> bấm Mua ngay)
function waitCheckoutPage() {
    var t = Date.now(), buyTaps = 0, lastBuy = 0;
    while (running && Date.now() - t < 20000) {
        var bl0 = ocrRegion(shot(), 0, H * 0.82, W, H * 0.18);
        if (findLine(bl0, /kich hoat|dat hang|tong \(/)) return true;
        // bảng chọn phân loại (màu sắc/size): giữ lựa chọn mặc định, bấm "Mua ngay"
        var mn = findLine(bl0, /mua ngay/);
        if (mn && Date.now() - lastBuy > 700) {
            if (buyTaps >= 2) {
                // bấm 2 lần chưa qua -> có thể chưa chọn phân loại: chọn ô đầu tiên rồi bấm lại
                var opt = ocrFind(/mau sac|phan loai|kich thuoc|size|loai/, 0, H * 0.3, W, H * 0.4);
                if (opt) { tapXY(W * 0.18, opt.b + H * 0.1); sleep(150); }
            }
            status("Bảng phân loại — bấm Mua ngay");
            tapLine(mn); buyTaps++; lastBuy = Date.now();
        }
        sleep(15);
    }
    return false;
}

// 1) chọn MoMo, không có thì COD. Phần thanh toán nằm cuối trang -> vuốt xuống trước rồi đọc
function choosePay() {
    for (var tries = 1; running && tries <= 4; tries++) {
        fling(true); fling(true); sleep(180);
        var ls = ocrRegion(shot(), 0, H * 0.15, W * 0.65, H * 0.7);
        var ln = findLine(ls, /momo/);
        if (ln) { var y = (ln.top + ln.b) / 2; tapXY(W * 0.92, y); return { name: "MoMo", y: y }; }
        if (tries >= 2) {
            var cl = findLine(ls, /thanh toan khi giao/);
            if (cl) { var y2 = (cl.top + cl.b) / 2; tapXY(W * 0.92, y2); return { name: "COD", y: y2 }; }
        }
    }
    return null;
}
// ô tròn chọn PTTT đã tô đỏ = đã chọn xong
function radioOn(img, y) {
    var n = 0;
    for (var yy = Math.round(y - 28); yy <= y + 28; yy += 6)
        for (var x = Math.round(W * 0.86); x < W * 0.985; x += 5)
            if (yy > 0 && yy < H && isRedPx(images.pixel(img, x, yy))) n++;
    return n >= 4;
}

// 2) ĐỔI PTTT CHO XONG rồi mới nhận nút "Đặt hàng":
//    - hộp thoại "Bạn sẽ mất ưu đãi" -> bấm "Thay đổi phương thức thanh toán"
//    - ô tròn MoMo/COD phải tô đỏ (chưa đỏ thì bấm lại, tối đa 3 lần)
//    - nút dưới cùng phải là "Đặt hàng" (tuyệt đối không nhận "Kích hoạt")
//    Vòng chạy liên tục, không nghỉ.
function waitOrderBtn(ms, sel) {
    var t = Date.now(), k = 0, lastDlg = 0, ok = !sel, taps = 1, tTap = Date.now();
    while (running && Date.now() - t < ms) {
        var img = shot(), dim = dimmed(img);
        if (dim || k++ % 4 == 3) {
            var dl = findLine(ocrRegion(img, W * 0.08, H * 0.4, W * 0.84, H * 0.45), /thay doi phuong thuc/);
            if (dl) { if (Date.now() - lastDlg > 500) { tapLine(dl); lastDlg = Date.now(); tTap = Date.now(); } continue; }
            if (dim && Date.now() - t < 1500) continue;   // hộp thoại đang hiện dần -> chưa làm gì
        }
        if (!ok) {
            if (radioOn(img, sel.y)) ok = true;
            else if (Date.now() - tTap > 900) {
                if (taps < 3 && !dim) { tapXY(W * 0.92, sel.y); taps++; tTap = Date.now(); continue; }
                if (taps >= 3) { ok = true; sel.unsure = true; }   // không thấy ô đỏ (màu khác?) -> dựa vào nút Đặt hàng
            }
            if (!ok) continue;
        }
        var b = ocrRegion(img, 0, H * 0.84, W, H * 0.14);   // cả dòng "Tổng" để so giá luôn
        if (!findLine(b, /kich hoat/)) { var o = findLine(b, /dat hang/); if (o) { o.tot = totalFromLines(b); return o; } }
    }
    return null;
}

// 3) bấm Đặt hàng
function placeOrder(o, pay) {
    status("Bấm Đặt hàng!");
    tapXY(W / 2, (o.top + o.b) / 2);
    if (pay == "COD") {
        sleep(1500);
        return "ĐÃ BẤM ĐẶT HÀNG (COD) — kiểm tra đơn";
    }
    var gone = waitFor(function () { return !inTikTok(); }, 15000);
    return gone ? "ĐÃ SANG MOMO — xác nhận thanh toán ngay!" : "Đã bấm Đặt hàng nhưng chưa sang MoMo — kiểm tra màn hình";
}

// báo kết quả rồi chờ bạn rời trang thanh toán; KHÔNG tự tắt -> vào lại trang thanh toán là chạy lại
function idle(msg) {
    status(msg + "\n→ Thoát trang thanh toán để dùng lại");
    device.vibrate(/MOMO|OK|ĐÃ BẤM/.test(msg) ? 1200 : 300);
    var gone = 0;
    while (running) {
        if (!inTikTok()) return;
        if (isCheckout(shot())) gone = 0; else if (++gone >= 2) return;
        sleep(80);
    }
}

// ---------- vòng canh ----------
function openFloat() {
    ui.run(function () {
        fw = floaty.window(
            <vertical bg="#dd000000" padding="8">
                <text id="ftxt" textColor="#ffffff" textSize="13sp" text="Săn Deal..." w="220"/>
                <button id="btnStop" text="■ DỪNG KHẨN CẤP" w="220" h="64" textSize="16sp" textColor="#ffffff" bg="#d32f2f"/>
                <text textColor="#ffcccc" textSize="11sp" text="hoặc bấm nút GIẢM ÂM LƯỢNG" w="220"/>
            </vertical>
        );
        fw.setPosition(30, Math.round(H * 0.035));   // sát trên cùng: không che giá / MoMo / nút Đặt hàng
        fw.btnStop.click(function () { emergencyStop(); });
    });
    sleep(300);
}

function emergencyStop() {
    if (!running) return;
    running = false;
    toast("ĐÃ DỪNG KHẨN CẤP");
    device.vibrate(600);
    if (fw) ui.run(function () { if (fw) fw.ftxt.setText("ĐÃ DỪNG KHẨN CẤP"); });
}

// phím giảm âm lượng = dừng khẩn cấp (Trợ năng nhận phím cứng)
try {
    events.observeKey();
    events.onKeyDown("volume_down", function () { emergencyStop(); });
} catch (e) { log("không bắt được phím âm lượng: " + e); }
function finish(result) {
    if (!result) result = "Đã dừng";
    status(result);
    device.vibrate(result.indexOf("MOMO") >= 0 || result.indexOf("OK") >= 0 ? 1500 : 400);
    running = false;
    var mine = fw;
    sleep(4000);
    // chỉ đóng nút nổi của lần chạy NÀY (trước đây lỡ bấm chạy lại trong 8s thì đóng mất nút nổi lần mới)
    ui.run(function () { if (mine) { try { mine.close(); } catch (e) {} if (fw === mine) fw = null; } });
}

// Giá để so ngưỡng = "Tổng (1 mặt hàng)" ở góc phải dưới (luôn hiện, khỏi kéo lên).
// Phải đọc SAU khi đã đổi sang MoMo/COD: lúc còn PayLater ("Kích hoạt") tổng có thể thấp giả (voucher PayLater).
function totalFromLines(bl) {
    var best = null;
    bl.forEach(function (ln) {
        var t = plain(ln.t);
        if (/%|tiet kiem|voucher|het han|dat hang|kich hoat|freeship/.test(t)) return;
        var s = String(ln.t), i = s.lastIndexOf(")");
        if (i >= 0) s = s.slice(i + 1);                    // "Tổng (1 mặt hàng) 199.230đ" -> phần sau ")"
        else if (ln.l < W * 0.45) return;                 // số tổng nằm bên phải
        s = s.replace(/\s/g, "").replace(/(\d)[Oo]/g, "$10").replace(/[Oo](\d)/g, "0$1")
            .replace(/(\d)[lI|]/g, "$11").replace(/[lI|](\d)/g, "1$1");
        var m = s.match(/\d{1,3}(?:[.,]\d{3})+/);
        if (!m) return;
        var p = parseInt(m[0].replace(/\D/g, ""));
        if (p >= 1000 && (!best || ln.top < best.top)) best = { p: p, top: ln.top };
    });
    return best ? best.p : 0;
}

// Đọc lại Tổng ngay ở đáy màn hình tới khi 2 lần đọc liền nhau trùng nhau và ≤ ngưỡng (tránh đọc lúc số đang đổi).
// Giá cao hơn -> KHÔNG đặt, cứ theo dõi tiếp; rời trang -> trả null.
function priceLoop(cfg, prev) {
    var last = "", gone = 0;
    while (running) {
        if (!inTikTok()) return null;
        var img = shot();
        var bl = bottomRed(img) ? ocrRegion(img, 0, H * 0.84, W, H * 0.14) : [];
        if (!(findLine(bl, /kich hoat|dat hang/) && findLine(bl, /tong/))) { if (++gone >= 2) return null; continue; }
        gone = 0;
        var p = totalFromLines(bl), o = findLine(bl, /kich hoat/) ? null : findLine(bl, /dat hang/);
        if (o && p > 0 && p <= cfg.price && p == prev) return { o: o, p: p };
        prev = p;
        var m = !o ? "Nút chưa thành 'Đặt hàng' — chờ" :
                !p ? "Chưa đọc được Tổng — đọc lại. Thấy: " + bl.map(function (l) { return l.t; }).join(" / ") :
                p > cfg.price ? "Tổng " + p.toLocaleString() + "đ > " + cfg.price.toLocaleString() + "đ — KHÔNG đặt, đang theo dõi giá" : "";
        if (m && m != last) { status(m + "\n(thoát trang để bỏ)"); last = m; }
    }
    return null;
}

// Chế độ nhanh: KHÔNG đụng danh sách / bảng chọn sản phẩm.
// Vào trang thanh toán là đổi MoMo/COD NGAY, rồi so "Tổng" (góc phải dưới) với ngưỡng và bấm Đặt hàng.
// Không tự tắt: lỗi hoặc xong 1 lần -> thoát trang, vào lại là chạy tiếp. Dừng hẳn = nút DỪNG / giảm âm lượng.
function fastPay(cfg) {
    running = true;
    openFloat();
    status("Cho phép chụp màn hình (chọn TOÀN MÀN HÌNH)...");
    if (!ensureCapture()) return finish("Cần quyền chụp màn hình — đã dừng");
    status("Đang khởi động bộ đọc chữ...");
    warmOcr();
    var lim = cfg.price ? " (tổng ≤ " + cfg.price.toLocaleString() + "đ)" : "";
    var last = "";
    while (running) {
        try {
            if (!inTikTok()) { sleep(100); continue; }
            var img = shot();
            if (!isCheckout(img)) {
                if (last != "wait") { status("Sẵn sàng" + lim + " — chờ trang thanh toán..."); last = "wait"; }
                sleep(10); continue;
            }
            last = "";
            var t0 = Date.now(), tm = [];
            status("Trang thanh toán — đổi PTTT...");
            var sel = choosePay();
            if (!sel) { idle("Không tìm thấy MoMo hay COD — không đặt"); continue; }
            var pay = sel.name;
            var t1 = Date.now();
            var o = waitOrderBtn(6000, sel);
            if (sel.unsure) pay += "(?)";
            tm.push("bấm " + pay + " " + (t1 - t0));
            tm.push("nút Đặt hàng " + (Date.now() - t1));
            if (!o) { idle("Nút dưới cùng chưa thành 'Đặt hàng' — không đặt"); continue; }
            if (cfg.price) {
                var t2 = Date.now(), r = priceLoop(cfg, o.tot);
                if (!r) continue;                            // đã rời trang / dừng
                o = r.o;
                tm.push("tổng " + r.p.toLocaleString() + "đ " + (Date.now() - t2));
            }
            tm.push("hết " + (Date.now() - t0));
            if (cfg.dry) { idle("CHẠY THỬ OK: " + pay + ", nút Đặt hàng sẵn sàng (không bấm). ms: " + tm.join(" | ")); continue; }
            idle(placeOrder(o, sel.name) + " | " + tm.join(" | "));
        } catch (e) {
            if (!running) break;
            status("Lỗi: " + e + " — vẫn chạy tiếp"); log(e); sleep(500);
        }
    }
    finish("Đã dừng");
}

function hunt(cfg) {
    running = true;
    openFloat();

    status("Cho phép chụp màn hình (chọn TOÀN MÀN HÌNH)...");
    if (!ensureCapture()) { status("Cần quyền chụp màn hình để đọc danh sách — đã dừng"); running = false; }

    if (running) { status("Đang khởi động bộ đọc chữ..."); warmOcr(); }
    if (running) { status("Chuyển sang TikTok, mở danh sách sản phẩm..."); waitFor(inTikTok, 60000); }

    var row = null, last = "", t0 = Date.now(), n = 0, result = null, price = 0, miss = 0;
    while (running) {
        if (!inTikTok()) { status("Đang ngoài TikTok, chờ..."); sleep(300); continue; }
        if (!listOpen()) {
            status("Mở DANH SÁCH SẢN PHẨM (bấm giỏ hàng trong live) — chưa tìm");
            row = null; sleep(300); continue;
        }
        if (!row) {
            var ts = Date.now();
            status("Đang tìm #" + cfg.idx + "...");
            row = scrollTo(cfg.idx);
            if (row) log("tìm #" + cfg.idx + " mất " + (Date.now() - ts) + "ms");
            if (!row) {
                status("Chưa thấy #" + cfg.idx + (_lastVis.length ? " — đang thấy số: " + _lastVis.join(",") : " — không đọc được ô số nào, mở đúng DANH SÁCH SẢN PHẨM"));
                _lastVis = []; sleep(300); continue;
            }
            if (cfg.mode != "m_btn") price = readPrice(shot(), row);
        }
        var tl = Date.now();
        var img = shot();
        var st = readButton(img, row);
        // cứ ~15 vòng kiểm tra lại vị trí hàng (danh sách có thể xê dịch) + đọc lại giá
        if (!st.has || n % 15 == 14) {
            var r2 = findRow(img, cfg.idx);
            if (r2.top === undefined) { if (++miss >= 2) { row = null; miss = 0; } continue; }
            miss = 0; row = r2; st = readButton(img, row);
            if (cfg.mode != "m_btn") price = readPrice(img, row);
        }
        st.price = price;
        if (shouldBuy(st, cfg)) {
            status("MUA #" + cfg.idx + (price ? " " + price + "đ" : ""));
            tapXY(st.x, st.y);
            var tb = Date.now();
            row = null;
            if (!waitCheckoutPage()) { status("Chưa vào được trang thanh toán — canh tiếp"); continue; }
            var tm = ["trang " + (Date.now() - tb)];
            var t1 = Date.now(), sel = choosePay();
            if (!sel) { idle("Không tìm thấy MoMo hay COD — không đặt, canh tiếp"); continue; }
            var pay = sel.name;
            tm.push(pay + " " + (Date.now() - t1));
            var o = waitOrderBtn(6000, sel);
            if (!o) { idle("Nút chưa thành 'Đặt hàng' — không đặt, canh tiếp"); continue; }
            // canh theo GIÁ: ở trang thanh toán cũng phải Tổng ≤ ngưỡng mới đặt
            if (cfg.price && (cfg.mode == "m_price" || cfg.mode == "m_both")) {
                var r = priceLoop(cfg, o.tot);
                if (!r) { status("Đã rời trang thanh toán — canh tiếp"); continue; }
                o = r.o; tm.push("tổng " + r.p.toLocaleString() + "đ");
            }
            tm.push("hết " + (Date.now() - tb));
            if (cfg.dry) { result = "CHẠY THỬ OK: " + pay + ", nút Đặt hàng sẵn sàng (không bấm). ms: " + tm.join(" | "); break; }
            result = placeOrder(o, pay) + " | " + tm.join(" | ");
            break;
        }
        n++;
        var s = "#" + cfg.idx + " | " + (price ? price.toLocaleString() + "đ" : "giá ?") +
                " | " + (Date.now() - tl) + "ms/vòng" +
                " | nút " + (st.has ? (st.lit ? "SÁNG" : "đen") : "?") +
                " | " + Math.round(n * 1000 / (Date.now() - t0)) + " lần/giây";
        if (s != last) { status(s); last = s; }
        sleep(POLL_MS);
    }
    finish(result);
}

// ---------- tự bình luận trong live ----------
// Ô nhập (EditText) chỉ hiện sau khi bấm vào "Thêm bình luận..." ở góc trái dưới của live.
var IME_ENTER = 16908372;   // android.R.id.accessibilityActionImeEnter (Android 11+)
function commentBox() { return a11y(className("android.widget.EditText")); }
// Live TikTok (đo trên máy 12/12): ô "Nhập..." (TextView id hbz trong FrameLayout is7) ở đáy ~0.95H
function openCommentBox() {
    var n = a11y(id("hbz")) ||
            a11y(textMatches(/^(Nhập|Bình luận|Thêm bình luận|Nói gì đó|Add comment|Say something).*/));
    // chỉ nhận ô ở sát đáy — tránh bấm nhầm dòng chat
    if (n) { var b = n.bounds(); if (b.centerY() > H * 0.86) { tap(n); return true; } }
    // không đọc được bằng Trợ năng -> đọc chữ góc trái dưới
    if (!ensureCapture()) return false;
    var ln = findLine(ocrRegion(shot(), 0, H * 0.88, W * 0.6, H * 0.12), /^nhap|binh luan|comment|noi gi|say something/);
    if (ln) { tapLine(ln); return true; }
    return false;
}
// Nút Gửi = nút NGOÀI CÙNG BÊN PHẢI của hàng ô nhập (id w43, có mũi tên w4e khi đã có chữ).
// Hai nút ở giữa (qlq, ql7) là biểu tượng cảm xúc/quà — không bấm.
function sendButton(et) {
    var g = a11y(id("w43"));
    if (g) return g;
    var eb = et.bounds(), best = null;
    clickable(true).find().forEach(function (n) {
        var b = n.bounds();
        if (b.left >= eb.right - 30 && Math.abs(b.centerY() - eb.centerY()) < eb.height() * 1.5 &&
            (!best || b.right > best.bounds().right)) best = n;
    });
    return best;
}
function boxText() { var e = commentBox(); return e ? String(e.text() || "") : null; }
function sendComment(msg) {
    var et = commentBox();
    if (!et) {
        if (!openCommentBox()) return "không thấy ô \"Nhập...\" ở đáy live";
        et = waitFor(commentBox, 1500);
        if (!et) return "bấm ô Nhập nhưng không mở ra ô gõ chữ";
    }
    if (!et.setText(msg)) return "không điền được chữ vào ô";
    var sb = waitFor(function () { return boxText() == msg ? sendButton(commentBox() || et) : null; }, 600);
    if (sb) tap(sb);
    else { try { et.performAction(IME_ENTER); } catch (e) { return "không thấy nút Gửi"; } }
    // gửi được thì ô trống lại (hoặc đóng)
    if (waitFor(function () { var t = boxText(); return t === null || t == "" || t != msg; }, 800)) return true;
    return "đã bấm Gửi nhưng chữ vẫn còn (bị chặn/giới hạn?)";
}

function commentLoop(cfg) {
    running = true;
    openFloat();
    status("Mở live TikTok — bắt đầu bình luận mỗi " + (cfg.every / 1000) + "s");
    waitFor(inTikTok, 60000);
    var i = 0, n = 0, fail = 0, last = "";
    while (running) {
        var tl = Date.now();
        if (!inTikTok()) { status("Đang ngoài TikTok — chờ"); sleep(300); continue; }
        var r;
        try { r = sendComment(cfg.msgs[i % cfg.msgs.length]); } catch (e) { r = String(e); }
        if (r === true) {
            n++; i++; fail = 0;
            status("💬 Đã gửi " + n + " bình luận (" + (Date.now() - tl) + "ms/lần)");
        } else {
            fail++;
            var m = "Chưa gửi được: " + r + (fail >= 5 ? " — có thể bị TikTok chặn/giới hạn" : "");
            if (m != last) { status(m); last = m; }
        }
        var wait = cfg.every - (Date.now() - tl);
        if (wait > 0) sleep(wait);
    }
    finish("Đã dừng bình luận — gửi " + n + " lần");
}

function diagWindows() {
    try {
        var ws = auto.service.getWindows(), out = [];
        for (var i = 0; i < ws.size(); i++) {
            var w = ws.get(i);
            out.push(winPkg(w) + "(type" + w.getType() + (w.isActive() ? ",active" : "") + ")");
        }
        return out.join(" ");
    } catch (e) { return "lỗi " + e; }
}

function dumpNode(n, depth, out) {
    if (!n || out.length > 4000) return;
    var r = new android.graphics.Rect(); n.getBoundsInScreen(r);
    var t = clean(n.getText()), d = clean(n.getContentDescription());
    if (t || d || n.isClickable() || n.isScrollable()) {
        out.push([depth, clean(n.getClassName()).replace(/^.*\./, ""), clean(n.getViewIdResourceName()).replace(/^.*:id\//, ""),
            t.substring(0, 80), d.substring(0, 80), r.left + "," + r.top + "," + r.right + "," + r.bottom,
            (n.isClickable() ? "C" : "") + (n.isEnabled() ? "E" : "") + (n.isSelected() ? "S" : "") +
            (n.isChecked() ? "K" : "") + (n.isScrollable() ? "R" : "")].join("|"));
    }
    for (var i = 0; i < n.getChildCount(); i++) dumpNode(n.getChild(i), depth + 1, out);
}

function diagDump(label) {
    var out = ["label=" + label + " ver=" + VERSION + " pkg=" + currentPackage(),
        "device=" + device.brand + " " + device.model + " android=" + device.release + " screen=" + W + "x" + H,
        "windows=" + diagWindows(),
        "depth|class|id|text|desc|bounds|flags(C=click E=enabled S=selected K=checked R=scroll)"];
    var t0 = Date.now();
    try {
        var ws = auto.service.getWindows();
        for (var i = 0; i < ws.size(); i++) {
            var w = ws.get(i), pk = winPkg(w);
            if (pk == "com.android.systemui" || pk == "com.sec.android.app.launcher") continue;
            out.push("#### window " + pk + " type" + w.getType());
            dumpNode(w.getRoot(), 0, out);
        }
    } catch (e) { out.push("lỗi đọc: " + e); }
    out.splice(2, 0, "doc_ms=" + (Date.now() - t0) + " dong=" + out.length);
    try {
        if (ensureCapture()) {
            var img = shot();
            out.push("#### OCR badges=" + JSON.stringify(badges(img)));
            ocrRegion(img, 0, 0, W, H).forEach(function (ln) { out.push("ocr|" + ln.t + "|" + ln.l + "," + ln.top + "," + ln.r + "," + ln.b); });
        } else out.push("#### OCR: không có quyền chụp màn hình");
    } catch (e) { out.push("#### OCR lỗi: " + e); }
    var txt = out.join("\n");
    files.ensureDir(DIR);
    files.write(DIR + "diag_" + label + ".txt", txt);
    device.vibrate(200);
    app.startActivity({
        action: "android.intent.action.SEND", type: "text/plain",
        extras: { "android.intent.extra.SUBJECT": "SanDeal diag " + label, "android.intent.extra.TEXT": txt }
    });
    return txt;
}
