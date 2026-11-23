// Run this FIRST on the EC2 box, before any cutover: does BSE answer from this IP?
//   node bse-check.mjs
// Exit 0 = BSE returned announcement rows. Exit 1 = blocked (403/429) or no data.
import https from 'node:https';
import zlib from 'node:zlib';

const HEADERS = {
	'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
	accept: 'application/json, text/plain, */*',
	'accept-language': 'en-US,en;q=0.9',
	'accept-encoding': 'gzip, deflate',
	origin: 'https://www.bseindia.com',
	referer: 'https://www.bseindia.com/'
};
const ymd = (d) => d.toISOString().slice(0, 10).replaceAll('-', '');
const to = new Date();
const from = new Date(Date.now() - 7 * 86_400_000);
const q = new URLSearchParams({ pageno: '1', strCat: '-1', strPrevDate: ymd(from), strScrip: '', strSearch: 'P', strToDate: ymd(to), strType: 'C', subcategory: '-1' });

// insecureHTTPParser: BSE sometimes sends a malformed folded header that fetch rejects.
https.get('https://api.bseindia.com/BseIndiaAPI/api/AnnSubCategoryGetData/w?' + q, { headers: HEADERS, insecureHTTPParser: true }, (res) => {
	const chunks = [];
	res.on('data', (c) => chunks.push(c));
	res.on('end', () => {
		let body = Buffer.concat(chunks);
		try {
			if (res.headers['content-encoding'] === 'gzip') body = zlib.gunzipSync(body);
			else if (res.headers['content-encoding'] === 'deflate') body = zlib.inflateSync(body);
		} catch { /* leave as is */ }
		if (res.statusCode !== 200) { console.log(`BLOCKED or failed: HTTP ${res.statusCode}`); process.exit(1); }
		try {
			const rows = JSON.parse(body.toString('utf8')).Table ?? [];
			console.log(rows.length ? `OK: BSE returned ${rows.length} announcements.` : 'HTTP 200 but no rows (try again on a weekday).');
			process.exit(rows.length ? 0 : 1);
		} catch { console.log('HTTP 200 but the body was not JSON (likely a block page).'); process.exit(1); }
	});
}).on('error', (e) => { console.log('Request error: ' + e.message); process.exit(1); });
