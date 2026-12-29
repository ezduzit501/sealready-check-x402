// Local dev server: node server.js (reads .env if present)
import "dotenv/config";
import app from "./api/index.js";
import express from "express";
app.use(express.static("public"));
const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`SealReady Check on http://localhost:${port}`));
