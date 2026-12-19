# EMBER DROP: BENGALURU — Online 3D Battle Royale

**Play Live (GitHub Pages):** https://sharief9381-tech.github.io/3d-gaming/  
**Repository:** https://github.com/Sharief9381-tech/3d-gaming

A realistic, Free Fire–inspired 3D Battle Royale set across **Bengaluru (Bangalore)** — built with **Three.js PBR lighting & reflections**, procedural high-res textures, layered urban gunfire SFX, smart AI bots, and **WebRTC online squad rooms** (PeerJS). Zero build step required.

## Bengaluru Map Landmarks (7 Iconic POIs)
- **VIDHANA SOUDHA** — Grand granite neo-Dravidian monument with central dome, fluted colonnade, corner cupolas, ceremonial stairs & fluttering flag.
- **CUBBON PARK** — Red State Central Library, stone fountain, bandstand gazebo, cobblestone paths & blooming **pink Tabebuia** trees.
- **MG ROAD & NAMMA METRO** — Elevated concrete metro viaduct with support piers, station canopy, **animated Purple Line train**, and commercial Darshini storefronts.
- **UB CITY** — Soaring reflective glass skyscraper, annex tower, glass skybridge & marble courtyard plaza.
- **ULSOOR LAKE** — Animated shimmering lake water, concrete promenade bollards & central landscaped island.
- **ELECTRONIC CITY** — Twin modern glass IT towers, tech campus plaza & parked BMTC buses.
- **KR MARKET** — Historic bazaar district with colorful tarp stalls, stacked crates & tight close-quarters alleys.

## Features
- **Realistic Materials & Vehicles**: Procedural PBR canvas textures (asphalt roads with bump maps & lane markings, granite arches, reflective glass curtain walls, hex Gloo Walls, water ripples), `RoomEnvironment` PBR reflections, golden-afternoon sky dome, **BMTC city buses**, **green/yellow auto-rickshaws**, and parked sedans for tactical cover.
- **Shrinking Safe Zone** with animated energy barrier wall, next-zone ring preview, timer phases, and escalating zone damage.
- **Arsenal**: `M4A1` (AR), `MP40` (SMG), `M1887` (Shotgun), `AWM` (Scoped Sniper), `G18` (Pistol) — with headshot multipliers, recoil, muzzle flashes, tracers, and third-person ADS.
- **Gloo Walls (`G` / `Q`)**: deploy destructible tactical cover anywhere mid-fight — bots deploy them too!
- **Loot & Healing**: medkits (`H`), armor vests & helmets (Lv1–Lv3), auto-pickup, and weapon swap prompts (`E` / `F`).
- **Online Multiplayer Rooms (WebRTC)**: click **HOST ROOM** to generate a 5-letter room code or shareable `?room=CODE` URL so friends can join online from any browser. Empty slots fill automatically with bots up to 20 survivors.
- **Desktop + Mobile Touch Controls**: WASD + Pointer Lock mouse on PC, virtual joystick + touch buttons on mobile/tablets.
- **Live Lobby & Skins**: 8 outfit palettes previewed on the animated 3D character before dropping in.

## Controls (PC)
| Key | Action |
|---|---|
| `WASD` / Arrows | Move |
| `Shift` | Sprint |
| `Space` | Jump (or Drop from Plane) |
| `F` | Drop from Plane / Swap Weapon |
| `E` | Swap Weapon |
| `Mouse` | Aim |
| `Left Click` | Fire |
| `Right Click` | ADS / Sniper Scope |
| `R` | Reload |
| `G` or `Q` | Deploy Gloo Wall |
| `H` | Use Medkit |
| `C` | Crouch |
| `1` / `2` / `3` / Wheel | Switch Weapon |
| `M` | Mute / Unmute SFX |

## Put It Online (Not Localhost)
Because `ember-drop/` is pure static HTML/CSS/ES modules, you can deploy it to a live HTTPS URL in seconds:

1. **Netlify Drop (zero CLI, 30 seconds)**: Open https://app.netlify.com/drop and drag the `ember-drop` folder onto the page to get a public `https://...netlify.app` link immediately.
2. **Vercel**: Install/connect the Vercel plugin in Antigravity (or run `vercel --prod` inside `ember-drop/`). `vercel.json` is already configured.
3. **Cloudflare Pages**: Connect this folder/repo to Cloudflare Pages with publish directory `.` (no build command).
