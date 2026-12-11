// ⬢ Hexmarch, the apps' front page: "Hexmarch is your table" (Heph 2026-12-11). It opens the other apps, lists the
// campaigns this device holds, sets up the referee's table server, deploys campaigns that Scribe built, and backs up
// or resets the device. Built with Vite and Svelte, so it can use the shared engine in ../engine.
import { mount } from 'svelte';
import './launcher.js';
import './deploy.css';
import Deploy from './Deploy.svelte';

// ?deploy=<campaign id> (the Deploy button by a campaign, or Scribe's "Deploy in Hexmarch"): hosting, Publish and
// Discord for that campaign (Heph 2026-12-11: "Scribe builds, Hexmarch deploys").
const deploy = new URLSearchParams(location.search).get('deploy');
const at = document.getElementById('deploy');
if (deploy && at) {
  at.hidden = false;
  mount(Deploy, { target: at, props: { campaignKey: deploy } });
  at.scrollIntoView();
}
