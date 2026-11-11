#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const chromeDir = path.join(rootDir, 'chrome-extension');
const firefoxDir = path.join(rootDir, 'firefox-extension');
const distDir = path.join(rootDir, 'dist');

console.log('🔄 Syncing Chrome extension to Firefox extension...');

// Ensure target directories exist
fs.mkdirSync(firefoxDir, { recursive: true });
fs.mkdirSync(distDir, { recursive: true });

// Recursive copy helper
function copyDir(src, dest, skipManifest = false) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (skipManifest && entry.name === 'manifest.json') {
      continue;
    }

    if (entry.isDirectory()) {
      copyDir(srcPath, destPath, false);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// Copy everything except manifest.json
copyDir(chromeDir, firefoxDir, true);

// Build Firefox manifest.json based on Chrome manifest
const chromeManifest = JSON.parse(fs.readFileSync(path.join(chromeDir, 'manifest.json'), 'utf8'));

const firefoxManifest = {
  manifest_version: 3,
  name: chromeManifest.name,
  version: chromeManifest.version,
  description: chromeManifest.description,
  permissions: chromeManifest.permissions.filter((p) => p !== 'sidePanel'),
  host_permissions: chromeManifest.host_permissions,
  content_scripts: [
    {
      matches: [
        "*://*.x.com/*",
        "*://*.twitter.com/*",
        "*://*.youtube.com/*"
      ],
      js: ["content/page-bridge.js"],
      run_at: "document_start"
    },
    {
      matches: [
        "*://*.x.com/*",
        "*://*.twitter.com/*",
        "*://*.youtube.com/*"
      ],
      js: ["content/extractor-bundle.js"],
      run_at: "document_idle"
    }
  ],
  web_accessible_resources: chromeManifest.web_accessible_resources,
  action: chromeManifest.action,
  sidebar_action: {
    default_title: 'CopyAll AI Sidebar',
    default_panel: 'ui/panel.html?mode=sidebar',
    default_icon: 'icons/icon48.png'
  },
  background: {
    scripts: ['background.js'],
    type: 'module'
  },
  commands: chromeManifest.commands,
  icons: chromeManifest.icons,
  browser_specific_settings: {
    gecko: {
      id: 'copyall-ai@local.akaki.dev',
      strict_min_version: '109.0'
    }
  }
};

fs.writeFileSync(
  path.join(firefoxDir, 'manifest.json'),
  JSON.stringify(firefoxManifest, null, 2) + '\n',
  'utf8'
);
console.log('✅ Firefox manifest.json successfully created with sidebar_action and gecko ID.');

// Package .zip archives
try {
  console.log('📦 Creating distribution zip packages...');
  execSync(`cd "${chromeDir}" && zip -r -q "${path.join(distDir, 'copyall-ai-chrome.zip')}" .`);
  execSync(`cd "${firefoxDir}" && zip -r -q "${path.join(distDir, 'copyall-ai-firefox.zip')}" .`);
  console.log('✅ Created dist/copyall-ai-chrome.zip');
  console.log('✅ Created dist/copyall-ai-firefox.zip');
} catch (err) {
  console.warn('⚠️ Zip packaging warning:', err.message);
}

console.log('🎉 Firefox sync and build completed successfully!');
