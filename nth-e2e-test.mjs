import fs from 'node:fs';
import { chromium } from 'playwright';

const GW = 'https://nth-mes-gateway.chiendx-work1.workers.dev';
const WEB_URL = 'https://chiendxwork1-ship-it.github.io/test2/';

async function checkStaticHtml() {
  const html = fs.readFileSync('index.html', 'utf8');
  if (!html.includes(GW)) throw new Error('index.html chưa trỏ API_URL về Cloudflare Worker');
  if (html.includes('script.google.com/macros/s/')) throw new Error('index.html còn sót link GAS trực tiếp');
  console.log('[PASS] Static check index.html');
}

async function checkApi() {
  const dm = await (await fetch(`${GW}?op=danh_muc`)).json();
  if (!dm?.ok) throw new Error('danh_muc lỗi: ' + JSON.stringify(dm));

  const qd = await (await fetch(`${GW}?op=hang_doi&tram=TAT_CA`)).json();
  if (!qd?.ok || !Array.isArray(qd.items)) throw new Error('hang_doi lỗi');

  const rid = 'AUTO_DEDUP_' + Date.now();
  const body = JSON.stringify({
    op: 'ghi_quet',
    request_id: rid,
    batch_id: 'TEST-AUTO-01',
    station: 'CẮT_1',
    action: 'XONG_CẮT',
    actor: 'Đỗ Xuân Chiến',
    note: 'E2E_DRY_RUN'
  });
  const r1 = await (await fetch(GW, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body })).json();
  const r2 = await (await fetch(GW, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body })).json();
  if (!r1?.ok || !r2?.ok) throw new Error('ghi_quet lỗi');

  const badGate = await (await fetch(GW, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      op: 'duyet_dieu_phoi',
      request_id: 'AUTO_AUTH_' + Date.now(),
      batch_id: 'TEST-AUTO-01',
      gate_status: 'ĐÃ_DUYỆT',
      actor: 'KHACH_LA'
    })
  })).json();
  if (badGate?.ok !== false) throw new Error('Phân quyền cửa điều tiết không chặn KHACH_LA');

  console.log(`[PASS] API & Auth (items=${qd.items.length}, dedup_r2=${Boolean(r2.dedup)})`);
}

async function checkUi() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];

  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });

  await page.goto(WEB_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1500);

  const tabs = ['Việc của tôi', 'Bàn Tổ máy', 'Duyệt lô / Cửa điều tiết', 'Hàng đợi QC', 'Nhật ký & Truy vết'];
  for (const label of tabs) {
    const btn = page.locator('.nav-btn', { hasText: label }).first();
    if (await btn.count()) {
      await btn.click();
      await page.waitForTimeout(600);
    }
  }

  const bodyText = await page.evaluate(() => document.body.innerText.trim());
  if (!bodyText || bodyText.length < 50) errors.push('EMPTY_BODY');

  await browser.close();
  if (errors.length) throw new Error('UI errors:\n' + errors.join('\n'));
  console.log('[PASS] UI E2E (0 console/page/HTTP errors across tabs)');
}

(async () => {
  await checkStaticHtml();
  await checkApi();
  await checkUi();
  console.log('ALL_PASSED');
})().catch(err => {
  console.error('[FAIL]', err.message);
  process.exit(1);
});
