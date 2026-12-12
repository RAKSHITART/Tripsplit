// TEST-ONLY stand-in for the OCR provider: always "reads" the same receipt.
import http from "node:http";
let calls = 0;
http.createServer((req, res) => { if (req.method === "GET") { res.writeHead(200); return res.end(String(calls)); } calls++; req.resume(); req.on("end", () => { res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ content: [{ type: "text", text: '{"merchant":"Cafe Mock","date":"' + new Date().toISOString().slice(0, 10) + '","amount":"250.00","currency":"INR"}' }] })); }); }).listen(54399, "127.0.0.1");
