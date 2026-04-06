# Getting Started

<cite>
**Referenced Files in This Document**
- [README.md](file://meetzo/README.md)
- [package.json](file://meetzo/package.json)
- [server/package.json](file://meetzo/server/package.json)
- [.env.example](file://meetzo/.env.example)
- [next.config.ts](file://meetzo/next.config.ts)
- [server/index.js](file://meetzo/server/index.js)
- [src/lib/firebase.ts](file://meetzo/src/lib/firebase.ts)
- [src/lib/socket.ts](file://meetzo/src/lib/socket.ts)
- [src/lib/face-verification.ts](file://meetzo/src/lib/face-verification.ts)
- [src/app/api/billing/create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [src/app/layout.tsx](file://meetzo/src/app/layout.tsx)
- [tsconfig.json](file://meetzo/tsconfig.json)
- [render.yaml](file://render.yaml)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Prerequisites](#prerequisites)
3. [Installation](#installation)
4. [Environment Variables](#environment-variables)
5. [Running Locally](#running-locally)
6. [Development Workflow](#development-workflow)
7. [Troubleshooting](#troubleshooting)
8. [Architecture Overview](#architecture-overview)
9. [Conclusion](#conclusion)

## Introduction
This guide helps you set up Meetzo for local development. It covers prerequisites, installation, environment configuration, running both the Next.js frontend and the Socket.IO server, and provides troubleshooting tips for common issues. The project integrates Next.js 16, Firebase, Socket.IO, and Razorpay for premium billing, with optional face verification capabilities.

## Prerequisites
- Operating system: Windows, macOS, or Linux
- Node.js version: The project requires Node.js 22.x as specified in the project configuration.
- Package manager: npm (ships with Node.js)
- Optional system dependencies for face verification:
  - FFmpeg static binary and Sharp image processing library are used by the frontend build pipeline and may require system-level tools depending on your OS. These are declared as external packages in the Next.js configuration.

Key indicators:
- Node.js requirement is enforced via engines in the frontend package configuration.
- FFmpeg and Sharp are listed as external packages in the Next.js configuration.

**Section sources**
- [package.json:5-7](file://meetzo/package.json#L5-L7)
- [next.config.ts:29](file://meetzo/next.config.ts#L29)

## Installation
Follow these steps to clone, install, and prepare the project locally.

1. Clone the repository to your machine.
2. Navigate to the frontend directory and install dependencies:
   - Run the frontend dependency installer.
3. Build the Next.js application:
   - Compile the frontend assets.
4. Start the Next.js server on a custom port:
   - Launch the production server on port 3002 as documented.

Next, prepare the Socket.IO server:

1. Navigate to the server directory.
2. Install server dependencies:
   - Install the server runtime dependencies.
3. Start the Socket.IO server:
   - Launch the server on port 3001 by default.

Notes:
- The frontend README documents the commands for building and starting the Next.js app.
- The server README documents installing and starting the Socket.IO server.

**Section sources**
- [README.md:14-31](file://meetzo/README.md#L14-L31)
- [server/package.json:1-16](file://meetzo/server/package.json#L1-L16)

## Environment Variables
Configure environment variables for local development. The project expects a .env.local file in the frontend root or equivalent environment injection in your hosting environment.

Required variables (frontend):
- Site and socket URLs
- Firebase configuration (public keys)
- Razorpay keys (public and secret)
- Face verification provider and optional endpoint/API key
- Socket tuning parameters for the realtime server

Optional variables (realtime server):
- CLIENT_ORIGIN for CORS origins
- Socket timing and buffer settings

Where to define:
- Frontend variables: .env.local in the meetzo directory
- Realtime variables: process environment when starting the server

Variable reference:
- See the example environment file for the complete list and defaults.
- The frontend reads Firebase keys from public environment variables.
- Billing routes check for both public and secret Razorpay keys.
- The Socket.IO server reads CORS and tuning parameters from environment variables.

**Section sources**
- [.env.example:1-19](file://meetzo/.env.example#L1-L19)
- [src/lib/firebase.ts:5-20](file://meetzo/src/lib/firebase.ts#L5-L20)
- [src/app/api/billing/create-order/route.ts:7-8](file://meetzo/src/app/api/billing/create-order/route.ts#L7-L8)
- [server/index.js:10-16](file://meetzo/server/index.js#L10-L16)

## Running Locally
Start both the frontend and the Socket.IO server to run the full local stack.

Frontend (Next.js):
- From the meetzo directory:
  - Install dependencies.
  - Build the application.
  - Start the server on port 3002.

Realtime server (Socket.IO):
- From the meetzo/server directory:
  - Install dependencies.
  - Start the server.

Networking expectations:
- The frontend resolves the Socket.IO URL based on the configured NEXT_PUBLIC_SOCKET_URL, falling back to localhost:3001 in development.
- The Socket.IO server listens on port 3001 by default and supports WebSocket and polling transports.

Verification:
- Confirm the frontend loads and connects to the Socket.IO server.
- Verify the realtime health endpoint is reachable.

**Section sources**
- [README.md:14-31](file://meetzo/README.md#L14-L31)
- [src/lib/socket.ts:3-22](file://meetzo/src/lib/socket.ts#L3-L22)
- [server/index.js:550-553](file://meetzo/server/index.js#L550-L553)

## Development Workflow
Recommended workflow for local development:

- Frontend:
  - Use the Next.js dev server for rapid iteration.
  - Leverage TypeScript and ESLint configurations included in the project.
  - Hot reload is enabled by default in development mode.

- Realtime server:
  - Use the Node.js process to run the server locally.
  - The server handles graceful shutdown on SIGTERM/SIGINT signals.

- Debugging:
  - Frontend: Inspect browser console and network tabs for Socket.IO and API failures.
  - Realtime server: Watch the console logs for connection events, queue status, and errors.

- Security headers and external packages:
  - The Next.js config sets security headers and marks FFmpeg and Sharp as external packages.

**Section sources**
- [package.json:8-12](file://meetzo/package.json#L8-L12)
- [tsconfig.json:1-35](file://meetzo/tsconfig.json#L1-L35)
- [next.config.ts:26-38](file://meetzo/next.config.ts#L26-L38)
- [server/index.js:557-581](file://meetzo/server/index.js#L557-L581)

## Troubleshooting
Common issues and resolutions:

- Port conflicts:
  - Frontend runs on port 3002; change the port argument if needed.
  - Realtime server runs on port 3001; adjust the PORT environment variable if conflicting.
  - Verify ports are free before starting services.

- Missing environment variables:
  - Frontend Firebase keys must be present for authentication and Firestore to initialize.
  - Razorpay keys must be provided for billing routes; otherwise, the server returns a 503-like response indicating missing keys.
  - Socket.IO server requires CLIENT_ORIGIN and tuning parameters if you customize them.

- Socket connection issues:
  - Ensure NEXT_PUBLIC_SOCKET_URL points to the correct local or remote URL.
  - Confirm the Socket.IO server is reachable at the configured URL.

- Face verification errors:
  - The local verification flow depends on face-api.js models being loaded from /models.
  - Ensure model files are served and accessible.
  - Video recording must be at least 2 seconds long for verification.

- FFmpeg and Sharp build issues:
  - Some systems require additional toolchains for native modules.
  - Review the external packages declaration and ensure your environment can compile native dependencies.

- CORS and origin mismatches:
  - The Socket.IO server applies CORS based on CLIENT_ORIGIN; ensure your frontend origin is included.

**Section sources**
- [README.md:14-31](file://meetzo/README.md#L14-L31)
- [src/lib/firebase.ts:14-22](file://meetzo/src/lib/firebase.ts#L14-L22)
- [src/app/api/billing/create-order/route.ts:19-24](file://meetzo/src/app/api/billing/create-order/route.ts#L19-L24)
- [src/lib/socket.ts:3-22](file://meetzo/src/lib/socket.ts#L3-L22)
- [src/lib/face-verification.ts:71-87](file://meetzo/src/lib/face-verification.ts#L71-L87)
- [next.config.ts:29](file://meetzo/next.config.ts#L29)
- [server/index.js:10-23](file://meetzo/server/index.js#L10-L23)

## Architecture Overview
High-level architecture for local development:

```mermaid
graph TB
subgraph "Frontend (Next.js)"
FE["Next.js App<br/>Port 3002"]
FB["Firebase SDK<br/>Public Keys"]
SO["Socket.IO Client<br/>Resolves URL"]
end
subgraph "Realtime Server (Socket.IO)"
RT["Socket.IO Server<br/>Port 3001"]
ORIG["CORS Origins"]
end
FE --> FB
FE --> SO
SO --> RT
RT --> ORIG
```

**Diagram sources**
- [README.md:14-31](file://meetzo/README.md#L14-L31)
- [src/lib/socket.ts:3-22](file://meetzo/src/lib/socket.ts#L3-L22)
- [server/index.js:10-23](file://meetzo/server/index.js#L10-L23)

## Conclusion
You now have the essentials to run Meetzo locally: install dependencies, configure environment variables, start both the Next.js frontend and the Socket.IO server, and troubleshoot common issues. For production deployments, refer to the provided Render blueprint and environment variable guidance.