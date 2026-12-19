# Prayer Globe

An interactive 3D full-stack Prayer Globe designed to encourage global prayer. Explore a dark, orbital night-view Earth with country outlines and major world cities, view demographic and [Joshua Project](https://joshuaproject.net/) missions statistics, and click to pray—watching each city and its surrounding region slowly illuminate in a warm amber-orange glow that fades and resets after a rolling 24-hour clock.

## Features

- **Dark Orbital 3D Earth (`Three.js` + `Globe.gl`)**: Starts dark and dim with subtle satellite night-side landmasses, crisp country borders, and a twinkling starfield.
- **Slow Orbital Amber-Orange Prayer Glow**: Counting a prayer sends an expanding golden ripple across the globe and slowly illuminates the city and surrounding region with realistic multi-layered orbital city lights.
- **Rolling 24-Hour Glow Clock**: Every prayer stays active for 24 hours (full brightness for 18 hours, gentle fade over the final 6 hours, resetting completely to dark at 24h00m00s), while preserving all-time prayer counts in SQLite.
- **Live Real-Time Sync**: Shared SQLite backend + Server-Sent Events (`/api/events`) so prayers light up the globe live across connected visitors.
- **Joshua Project API Integration**: Server-side cached proxy (`/api/jp/*`) providing country demographics, religious breakdowns, 10/40 Window status, top Unreached People Groups, and the **Unreached of the Day** spotlight.
- **Encouragement Tools**: Guided contextual prayer prompts, instant city/country search, and **Pray for a Dark City** to illuminate unprayed places on Earth.

## Getting Started

### Prerequisites
- Node.js 22+ (uses built-in `node:sqlite`)
- A free [Joshua Project API Key](https://api.joshuaproject.net/)

### Setup

1. Copy `.env.example` to `.env` and add your Joshua Project API key:
   ```bash
   cp .env.example .env
   ```
   ```env
   JOSHUA_PROJECT_API_KEY=your_api_key_here
   PORT=3001
   ```
   *(Your `.env` file is gitignored and only read by the backend server.)*

2. Install dependencies:
   ```bash
   npm install
   npm --prefix server install
   npm --prefix client install
   ```

3. Run in development mode (Express API on `:3001` + Vite client on `:5173`):
   ```bash
   npm run dev
   ```

4. Build and run in production mode (single server on `:3001`):
   ```bash
   npm run build
   npm start
   ```

5. Run automated tests:
   ```bash
   npm test
   ```
