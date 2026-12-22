import { api } from "./api.js";
import { fmtSize, saveBlob } from "./ui.js";

const params = new URLSearchParams(location.search);
const id = params.get("id") || "";
const name = params.get("name") || "image.png";
const size = Number(params.get("size") || 0);

const nameEl = document.getElementById("photo-name");
const subEl = document.getElementById("photo-sub");
const imgEl = document.getElementById("img");
const spinEl = document.getElementById("spin");
const errEl = document.getElementById("err");
const saveBtn = document.getElementById("btn-save");

nameEl.textContent = name;
document.title = `${name} — Beam`;
subEl.textContent = size ? fmtSize(size) : "Loading…";

let blob = null;
let zoomed = false;

imgEl.addEventListener("click", (e) => {
  zoomed = !zoomed;
  if (zoomed) {
    const rect = imgEl.getBoundingClientRect();
    const ox = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
    const oy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    imgEl.style.transformOrigin = `${ox}% ${oy}%`;
    imgEl.style.transform = "scale(2)";
    imgEl.style.cursor = "zoom-out";
  } else {
    imgEl.style.transform = "scale(1)";
    imgEl.style.cursor = "zoom-in";
  }
});

saveBtn.addEventListener("click", () => {
  if (blob) saveBlob(blob, name);
});

async function load() {
  if (!id) throw new Error("Missing image ID");
  const res = await api(`/shares/${encodeURIComponent(id)}/file`, { raw: true });
  blob = await res.blob();
  const url = URL.createObjectURL(blob);
  imgEl.onload = () => {
    spinEl.remove();
    imgEl.style.opacity = "1";
    imgEl.style.transform = "scale(1)";
    subEl.textContent = `${imgEl.naturalWidth} × ${imgEl.naturalHeight} · ${fmtSize(blob.size)}`;
    saveBtn.disabled = false;
  };
  imgEl.src = url;
}

load().catch((e) => {
  spinEl.remove();
  errEl.textContent = e && e.message ? e.message : "Couldn't load image";
  errEl.classList.remove("hidden");
  subEl.textContent = "Unavailable";
});
