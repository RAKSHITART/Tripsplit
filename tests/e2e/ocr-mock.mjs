// TEST-ONLY stand-in for the OCR provider: always "reads" the same receipt.
import http from "node:http";
http.createServer((req, res) => { req.resume(); req.on("end", () => { res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ content: [{ type: "text", text: '{"merchant":"Cafe Mock","date":"' + new Date().toISOString().slice(0, 10) + '","amount":"250.00","currency":"INR"}' }] })); }); }).listen(54399, "127.0.0.1");
