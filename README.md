# Jamango Built-In Template Traits

This repo is the Jamango-authored built-in traits package for template worlds. It is designed to be synced directly into a world script folder with Jamango's local-folder sync.

Jamango expects source files under `src/`, so the important files are:

- `src/client.ts`
- `src/server.ts`
- `src/config.ts`
- `src/traits/`
- `src/client/`
- `src/server/`
- `src/shared/`

The implementation follows the current avatar and animation APIs and the HUD performance pattern from the Jamango engine docs:

- UI nodes and styles are created once.
- HUD text updates only when values change.
- Leaderboards refresh on an interval, not every frame.
- Browser key listeners and timers are avoided in gameplay code.
- Animation traits use `J.characterPlayAnimation`.
- Avatar traits use `J.getCharacterAvatar` and `J.setCharacterAvatarByConfig`.
- Vehicle support is preserved and initialized by default.

## Entry Points

`src/client.ts` initializes:

- HUD and client systems.
- Dialogue, notifications, counters, timers, leaderboards.
- NPC nameplates and animation loops.
- Zombie avatar/locomotion visuals.
- Avatar overrides.
- Held GLB/prop item visuals.
- Vehicle UI and vehicle client runtime.

`src/server.ts` initializes:

- Player setup and movement defaults.
- Spawns, checkpoints, death/respawn.
- Timers and leaderboard writes.
- Collectables and collectable gates.
- Signals, chains, moving platforms, disappearing platforms.
- Velocity impulses, gravity areas, projectiles.
- Dialogue interaction dispatch.
- Zombie pathing and NPC look-at behavior.
- Vehicle server runtime.

## Built-In Traits

Core player/world:

- `player`
- `playerPermissions`
- `spawn`
- `checkpoint`
- `deathOnCollide`
- `enableBySignal`
- `signalSendOnCollision`
- `chain`

Movement and platforming:

- `bobbing`
- `spinning`
- `movingPlatform`
- `disappearingPlatform`
- `velocityImpulse`
- `gravityArea`

Game-loop traits:

- `timerStart`
- `timerFinish`
- `leaderboardSettings`
- `leaderboard`
- `collectable`
- `collectableGate`
- `counterHUD`
- `displayNotification`
- `playSoundOnCollision`
- `bgmPlaylist`
- `projectileSpawner`

NPC and avatar traits:

- `npcName`
- `dialogueNPC`
- `npcAnimationLoop`
- `npcLookAtNearestPlayer`
- `zombie`
- `avatarOverride`
- `heldItemVisual`
- `playAnimationOnSignal`

Vehicle traits:

- `vehicle`
- `playerVehicleMount`

## Notes

The old `items` API is not used. GLB/prop held visuals are handled through mesh attachment APIs.

The old emote API is not used. NPC actions, loops, overlays, and emote-like behavior are handled through authored animation assets and `J.characterPlayAnimation`.

The previous leaderboard approach has been replaced. Leaderboards are defined through `J.leaderboards.defineLeaderboard`, submitted from server systems, and displayed with cached DOM rows refreshed on a timer.
