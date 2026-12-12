// ⬢ Hexmarch, the apps' front page: "Hexmarch is your table" (Heph 2026-12-11). It opens the other apps, lists the
// campaigns this device holds, sets up the referee's table server, deploys campaigns that Scribe built, and backs up
// or resets the device. Built with Vite and Svelte, so it can use the shared engine in ../engine.
import { mount } from 'svelte';
import './launcher.js';
import './deploy.css';
import Deploy from './Deploy.svelte';
import Invite from './Invite.svelte';
import Session from './Session.svelte';

// ?deploy=<campaign id> (the Deploy button by a campaign, or Scribe's "Deploy in Hexmarch"): hosting, Publish and
// Discord for that campaign (Heph 2026-12-11: "Scribe builds, Hexmarch deploys").
const ask = new URLSearchParams(location.search);
const deploy = ask.get('deploy');
// ?invite=<campaign id>&party=<id> (the Atlas's Invite a player, the Companion's Settings, or Invite by a campaign):
// Hexmarch makes the invitation and sends it (Heph 2026-12-12).
const invite = ask.get('invite');
// ?session=<campaign id>&party=<id> (the Session button by a campaign, or the Companion and the Atlas): Start Session and
// End Session, which run the ruleset's session.onstart and session.onfinish (Heph 2026-12-12).
const session = ask.get('session');
const at = document.getElementById('deploy');
if (deploy && at) {
  at.hidden = false;
  mount(Deploy, { target: at, props: { campaignKey: deploy } });
  at.scrollIntoView();
} else if (session && at) {
  at.hidden = false;
  mount(Session, { target: at, props: { campaignKey: session, party: ask.get('party') ?? '' } });
  at.scrollIntoView();
} else if (invite && at) {
  at.hidden = false;
  mount(Invite, { target: at, props: { campaignKey: invite, party: ask.get('party') ?? '' } });
  at.scrollIntoView();
}
