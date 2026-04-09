# 🚀 Meetzo - Wireframe & Feature Architecture

Based on the detailed modern design script you provided, here is the comprehensive page-by-page wireframe layout and the underlying feature architecture to kickstart development.

## 📱 PART 1: PAGE-BY-PAGE WIREFRAME SCRIPT

### 1. Home Page (`/`)
**Goal:** High-conversion, exciting, trust-building.

*   **Header (Sticky & Glassmorphism):**
    *   **Left:** Logo Icon + Brand Name (*Meetzo*) with a subtle pink-to-cyan gradient text.
    *   **Center:** Links (Features, How it works, Safety, Premium) - hidden on mobile behind a hamburger menu.
    *   **Right:** `Start Chat` (Primary Gradient Outline Button) + `Login` (Ghost Button).
*   **Hero Section:**
    *   **Background:** Dark Base (`#070B14`) with slow moving, blurred neon orbs (Pink & Violet).
    *   **Left Column:**
        *   `H1`: "Random chat, reimagined. Meet someone new instantly." (Outfit Font, Bold).
        *   `Subtitle`: "Anonymous random text and video chat platform. Modern, fast, and secure." (Inter Font, Muted Text).
        *   `Primary CTA`: 🔴 "Start Random Chat" (Solid gradient button with pulse animation).
        *   `Secondary CTA`: 🎥 "Start Video Call" (Glass button with border glow).
        *   `Trust Badges`: 🔒 Anonymous by default | ⚡ Instant matching | 🛡️ Safe & moderated.
    *   **Right Column (Visual):**
        *   A 3D tilted glassmorphism mockup showing a preview of a video call and text bubble floating out smoothly.
*   **Live Activity Strip:**
    *   A horizontal glass container spanning the width.
    *   `[🟢 18.2K Online]` | `[⏱️ 3.1s Avg Match]` | `[🌍 92 Countries]`
*   **Mode Selection Section:**
    *   Headline: "Choose Your Setup"
    *   **Card 1 (Text Chat):** Keyboard Icon. "Fast, low-bandwidth, and fully anonymous." CTA: `Text Chat`.
    *   **Card 2 (Video Chat):** Camera Icon. "Face-to-face interaction instantly." CTA: `Video Chat`.
*   **Footer:**
    *   Minimal dark glass strip. Links (Terms, Privacy, Safety, Report). Copyright text.

---

### 2. Loading / Matching Screen (`/match`)
**Goal:** Keep user engaged while waiting.

*   **Layout:** Centered content on a dark background showing animated gradient pulsing rings.
*   **Center Visual:** User's avatar/icon connecting via a dotted animated line to a pulsating question mark `(?)` icon placeholder.
*   **Text:** "Finding someone active..." -> "Matching you now..." (Cycles with typing effect).
*   **Stats (Bottom):** "2,104 users currently searching."
*   **Action:** `[Cancel / Back to Home]` (Ghost button).

---

### 3. Text Chat Interface (`/chat/text`)
**Goal:** Clean, focused communication without distractions.

*   **Top Bar (Sticky):**
    *   **Left:** `[Back Icon]` Logo.
    *   **Center:** Status indicator: 🟢 "Stranger is connected".
    *   **Right:** `[🚨 Report]` (Red muted text/icon) + `[⏭️ Next Stranger]` (Bold Cyan Button).
*   **Chat Body (Middle):**
    *   Scrollable area.
    *   *System Message:* "You're now chatting with a random stranger. Say hi!" (Centered, small, gray text).
    *   *My Bubbles (Right):* Primary Pink gradient background.
    *   *Stranger Bubbles (Left):* Surface glass color (`rgba(255,255,255,0.08)`) with white text.
    *   *Typing indicator:* Three animated bounce dots on the left.
*   **Input Area (Bottom Pinned):**
    *   Glassmorphism floating dock layout.
    *   Input Field: "Type a message... (Enter to send)"
    *   `[😊 Emoji]` icon inside input.
    *   `[➤ Send]` action icon on the right (glows when text is entered).

---

### 4. Video Chat Interface (`/chat/video`)
**Goal:** Immersive, face-to-face, frictionless controls.

*   **Desktop Layout (Split Screen) / Mobile Layout (Stacked Screen):**
    *   **Stranger Tile (Main/Top):** Fills most of the screen. Dark vignette over the video. 
    *   **My Tile (PIP/Bottom or side):** Small Picture-in-Picture window overlay or side-by-side depending on screen width.
*   **Overlays on Video Tiles:**
    *   Connection quality indicator (📶 Green/Yellow/Red).
    *   Mic Muted icon if stranger is muted.
*   **Control Dock (Bottom Center Floating Bar):**
    *   Glass pill-shaped bar.
    *   `[🎤 Mic Toggle]` (Mute/Unmute).
    *   `[📷 Cam Toggle]` (Video On/Off).
    *   `[🛑 End Chat]` (Red Icon).
    *   `[⏭️ NEXT]` (Large Floating Action Button, Primary Gradient, highly visible).
    *   `[🚨 Report]` (Small warning icon on the side).

---

### 5. Modals & Popups

*   **Permissions Modal (Video/Audio):**
    *   Center pop-up, background blurred.
    *   Icon: Sparkly Camera & Mic.
    *   "Action Required: We need access to your camera and mic to start the video chat."
    *   `[Allow Access]` (Solid Button) | `[Continue without Video]` (Text Link).
*   **Report User Modal:**
    *   Title: "Report User"
    *   Options List (Radio Buttons): Spam, Nudity/Inappropriate, Harassment, Underage.
    *   Action: `[Submit & Skip to Next]` (Red Button).
*   **Confirm Skip (Optional setting):** "Are you sure you want to end this chat?" (Check box: *Don't show again*).

---

## ⚙️ PART 2: FEATURE & BACKEND ARCHITECTURE

To achieve the "fast, instant, and real-time" requirements, the tech stack must be heavily event-driven and performant.

### 1. Technology Stack Selection
*   **Frontend GUI:** **Next.js (React)** - Great for SEO on landing pages, super-fast client-side routing for the chat applications.
*   **Styling & UI:** **TailwindCSS** (for rapid glassmorphism/gradient dev) + **Framer Motion** (for the smooth Gen-Z motion, hover lifts, mode switching animations).
*   **State Management:** **Zustand** (lightweight, perfect for handling WebRTC/Socket realtime states).
*   **Real-time Communication (Text/Signaling):** **Socket.IO** (handles fallbacks/reconnects smoothly) or bare **WebSockets** (lowest latency).
*   **Video Communication:** **WebRTC** (Peer-to-Peer handling) + **simple-peer** wrapper. Uses STUN/TURN servers to penetrate NAT/firewalls.
*   **Wait Queue & Matching Engine:** **Redis** (In-Memory Database). Lightning-fast polling and sorting of queued users.
*   **Database (Users/Reports):** **PostgreSQL** (via Prisma ORM or Supabase) for persisting reports, bans, metadata, and premium user data.

### 2. High-Level Backend Modules

#### A. The Matching Engine (Redis + Node.js)
*   When a user clicks "Start", they join a WebSocket instance.
*   The Server places their `socket_id` and preferences (Mode: Video/Text) into a **Redis List/Queue**.
*   A background worker loops and pops 2 compatible users from the queue.
*   The Server registers a unique `room_id` and emits `match_found` to both socket clients.

#### B. The Signaling Server (WebRTC)
*   For video chat, once matched, User A (Initiator) generates a WebRTC "Offer".
*   Sends Offer to Server -> Server securely forwards to User B.
*   User B generates an "Answer" -> Sends to Server -> Server forwards to User A.
*   A direct Peer-to-Peer connection is established. Video streams directly between users (reduces server cost by 99% and ensures absolute privacy since video doesn't route through your servers).

#### C. Moderation & Trust Module
*   **Anonymous Sessions:** Users receive a temporary JWT token on load (e.g., `guest_xyz123`).
*   **IP Hashing:** Instead of storing raw IPs which is a privacy concern, store a SHA-256 hashed IP for banning. Complies with GDPR while blocking bad actors.
*   **Report API:** `/api/v1/report` - Accepts chat logs (last 15 messages) or reason codes to flag a socket session to the admin dashboard. 

### 3. Database Schema (High-Level MVP)

*   **Table: `Reports`**
    *   `id` (UUID, Primary Key)
    *   `reporter_ip_hash` (String)
    *   `offender_ip_hash` (String)
    *   `reason` (Enum String)
    *   `timestamp` (Datetime)
*   **Table: `BannedUsers`**
    *   `ip_hash` (String, Unique)
    *   `ban_duration` (Datetime / Infinite)
    *   `reason` (String)

### 4. Admin Structure (Overview)
*   **Dashboard URL:** `/admin/live`
*   **Live Metrics:** Active WebSocket Connections, Total Matches Today, Server CPU/Memory load.
*   **Queue Box:** Visualizes the `User Wait Queue` vs. `Active Chat Rooms`.
*   **Moderation Panel:** Real-time feed of incoming user reports sorted by severity to take quick action (Disconnect/Ban button next to reported hash).

---

## 🚀 PART 3: ROADMAP TO DEVELOPMENT

1.  **Phase 1: Setup & UI (The "Wow" Factor) 🎨**
    *   Initialize Next.js + TailwindCSS.
    *   Translate the color system (Pink, Violet, Cyan) into CSS variables.
    *   Build all static pages (`/`, `/terms`, `/safety`) and UI components (Cards, Buttons, Nav) using Framer Motion.
2.  **Phase 2: Text Chat Core Engine 💬**
    *   Build the Node.js + Socket.io server.
    *   Implement Redis matching queue logic.
    *   Tie the Text Chat UI to socket events (`find_match`, `receive_message`, `stranger_disconnected`).
3.  **Phase 3: WebRTC Video Engine 🎥**
    *   Implement browser MediaDevices API to prompt for Camera/Mic permissions cleanly.
    *   Build WebRTC signaling hooks over the existing Socket server.
    *   Test peer-to-peer connection locally, then deploy basic STUN/TURN servers (e.g., Google STUN + Twilio TURN) for reliability.
4.  **Phase 4: Safety & Polish 🛡️**
    *   Add reporting endpoints and database schema via Prisma.
    *   Refine responsive design for mobile (making sure bottom docks don't overlap system keyboards).
    *   Deploy with Cloudflare in front: Cloudflare Worker for realtime, and a Node-capable host for verification-heavy backend workloads.
