# VLSM Subnet Calculator

A lightweight, client-side **Variable-Length Subnet Mask (VLSM)** calculator for IPv4 networks.

## Features

- **Flexible Input**: Enter any IPv4 major network and `/CIDR` prefix (`/8`–`/30`), or paste CIDR notation directly (e.g. `192.168.10.0/24`).
- **Automatic Largest-First Allocation**: Sorts subnets by required host count descending and calculates contiguous power-of-2 subnet blocks.
- **Complete Subnet Breakdown**:
  - Network Address & `/CIDR`
  - Subnet Mask (and optional Wildcard Mask)
  - First Usable & Last Usable Host Addresses
  - Broadcast Address
  - Usable Hosts & Efficiency %
- **Visual Address Space Bar**: Proportional overview of allocated blocks and remaining unallocated IPs.
- **Quick Export**: Click any IP/mask to copy, copy the full table, or export to CSV.
- **Light & Dark Mode**: Automatic system preference with manual toggle.

## Running Locally

No build step required—open `index.html` directly in your browser or serve the folder with any static web server (XAMPP, VS Code Live Server, etc.).

## Deploying to Vercel

This project is a static site (`index.html`, `styles.css`, `app.js`) and deploys out of the box on Vercel with no build command required.
