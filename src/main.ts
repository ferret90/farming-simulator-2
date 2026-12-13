import JSZip from "jszip";
import "./style.css";

type Costume = { name: string; md5ext: string; dataFormat: string; rotationCenterX: number; rotationCenterY: number; bitmapResolution?: number };
type Target = { isStage: boolean; name: string; x?: number; y?: number; size?: number; direction?: number; visible?: boolean; currentCostume?: number; rotationStyle?: string; layerOrder?: number; costumes: Costume[] };
type ScratchProject = { targets: Target[]; meta?: { semver?: string } };

const PROJECT_URL = "./Farming%20Simulator%202%20REUPLOAD.sb3";
const canvas = document.querySelector<HTMLCanvasElement>("#stage");
const statusEl = document.querySelector<HTMLElement>("#status");
const loadingEl = document.querySelector<HTMLElement>("#loading");
const infoEl = document.querySelector<HTMLElement>("#project-info");
const reloadButton = document.querySelector<HTMLButtonElement>("#reload");
const fullscreenButton = document.querySelector<HTMLButtonElement>("#fullscreen");
if (!canvas || !statusEl || !loadingEl || !infoEl || !reloadButton || !fullscreenButton) throw new Error("Required game page element is missing.");
const ctx = canvas.getContext("2d");
if (!ctx) throw new Error("Canvas is not supported by this browser.");

let project: ScratchProject | null = null;
let archive: JSZip | null = null;
const images = new Map<string, HTMLImageElement>();

function status(message: string): void { statusEl!.textContent = message; }

async function loadCostume(path: string): Promise<HTMLImageElement> {
  const cached = images.get(path);
  if (cached?.complete && cached.naturalWidth > 0) return cached;
  if (!archive) throw new Error("Project archive is not loaded.");
  const file = archive.file(path);
  if (!file) throw new Error("Missing costume asset: " + path);
  const blob = await file.async("blob");
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  images.set(path, image);
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Could not decode costume: " + path));
  });
  return image;
}

function getCostume(target: Target): Costume | undefined {
  if (!target.costumes.length) return undefined;
  const index = Math.max(0, Math.min(target.currentCostume ?? 0, target.costumes.length - 1));
  return target.costumes[index];
}

async function prepare(data: ScratchProject): Promise<void> {
  const targets = data.targets.filter((target) => target.isStage || target.visible !== false);
  let loaded = 0;
  for (const target of targets) {
    const costume = getCostume(target);
    if (!costume) continue;
    try { await loadCostume(costume.md5ext); } catch (error) { console.warn(error); }
    loaded += 1;
    status("Loaded " + loaded + " of " + targets.length + " visible costumes…");
  }
}

function drawTarget(target: Target): void {
  const costume = getCostume(target);
  if (!costume) return;
  const image = images.get(costume.md5ext);
  if (!image || !image.complete || !image.naturalWidth) return;
  const scale = (target.size ?? 100) / 100;
  const resolution = costume.bitmapResolution || 1;
  const x = target.isStage ? 0 : (target.x ?? 0);
  const y = target.isStage ? 0 : (target.y ?? 0);
  const angle = !target.isStage && target.rotationStyle === "all around" ? (90 - (target.direction ?? 90)) * Math.PI / 180 : 0;
  ctx!.save();
  ctx!.translate(canvas!.width / 2 + x * 2, canvas!.height / 2 - y * 2);
  if (angle) ctx!.rotate(angle);
  if (!target.isStage && target.rotationStyle === "left-right" && (target.direction ?? 90) < 0) ctx!.scale(-1, 1);
  ctx!.drawImage(image, -costume.rotationCenterX / resolution * scale * 2, -costume.rotationCenterY / resolution * scale * 2, image.naturalWidth / resolution * scale * 2, image.naturalHeight / resolution * scale * 2);
  ctx!.restore();
}

function render(): void {
  if (!project) return;
  ctx!.clearRect(0, 0, canvas!.width, canvas!.height);
  ctx!.fillStyle = "#fff";
  ctx!.fillRect(0, 0, canvas!.width, canvas!.height);
  const ordered = [...project.targets].sort((a, b) => (a.layerOrder ?? 0) - (b.layerOrder ?? 0));
  ordered.forEach((target) => { if (target.isStage || target.visible !== false) drawTarget(target); });
}

async function start(): Promise<void> {
  loadingEl!.classList.remove("hidden");
  status("Reading the Scratch project archive…");
  infoEl!.textContent = "Loading source project";
  try {
    const response = await fetch(PROJECT_URL, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not fetch the original SB3 file (HTTP " + response.status + "). Make sure it remains in the repository root.");
    archive = await JSZip.loadAsync(await response.blob());
    const projectFile = archive.file("project.json");
    if (!projectFile) throw new Error("The SB3 archive does not contain project.json.");
    project = JSON.parse(await projectFile.async("text")) as ScratchProject;
    if (!Array.isArray(project.targets)) throw new Error("The Scratch project data is invalid.");
    await prepare(project);
    render();
    const sprites = project.targets.filter((target) => !target.isStage).length;
    infoEl!.textContent = sprites + " sprites · " + project.targets.length + " total targets · Scratch " + (project.meta?.semver ?? "project");
    status("Stage assets loaded. Gameplay runtime is the next development step.");
    loadingEl!.classList.add("hidden");
  } catch (error) {
    console.error(error);
    status(error instanceof Error ? error.message : "An unknown error occurred.");
    infoEl!.textContent = "Project could not be loaded";
  }
}

reloadButton.addEventListener("click", () => { images.clear(); void start(); });
fullscreenButton.addEventListener("click", async () => {
  const frame = document.querySelector<HTMLElement>(".game-frame");
  if (!frame) return;
  if (document.fullscreenElement) await document.exitFullscreen();
  else await frame.requestFullscreen();
});
void start();
