import * as J from "jamango";
import {
    AvatarOverrideTrait,
    ChainTrait,
    CheckpointTrait,
    CollectableAreaTrait,
    CollectableTrait,
    DEFAULT_TIME_LEADERBOARD,
    DeathOnCollideTrait,
    DialogueNPCTrait,
    DisappearingPlatformTrait,
    DisplayNotificationTrait,
    EnableBySignalTrait,
    GravityAreaTrait,
    LeaderboardTrait,
    LeaderboardSettingsTrait,
    MovingPlatformTrait,
    NPCLookAtNearestPlayerTrait,
    PlayerCheckpointTrait,
    PlayerCollectablesTrait,
    PlayerPermissionsTrait,
    PlayerTimerTrait,
    PlayerTrait,
    ProjectileSpawnerTrait,
    SignalSendOnCollisionTrait,
    SpawnTrait,
    TimerFinishTrait,
    TimerStartTrait,
    VelocityImpulseTrait,
    ZombieTrait,
} from "../traits";
import {
    BuiltInSignalCommand,
    OpenDialogueCommand,
    PlayLocalSoundCommand,
    PlaySpatialSoundCommand,
    RespawnPlayerCommand,
    ShowNotificationCommand,
} from "../shared/commands";
import {
    addVec3,
    distanceSquared,
    emitBuiltInSignal,
    lerpVec3,
    normalizeVec3,
    scaleVec3,
    yawQuatFromDirection,
} from "../shared/utils";

type MovingPlatformState = {
    origin: J.Vec3;
    quaternion: J.Quat;
    startTime: number;
};

type DisappearingState = {
    mode: "visible" | "armed" | "hidden";
    at: number;
    position: J.Vec3;
    quaternion: J.Quat;
};

type RespawnRequest = {
    at: number;
};

type ProjectileState = {
    removeAt: number;
};

const leaderboardHandles = new Map<string, J.LeaderboardId>();
const movingPlatforms = new Map<J.EntityId, MovingPlatformState>();
const disappearingPlatforms = new Map<J.EntityId, DisappearingState>();
const pendingRespawns = new Map<J.EntityId, RespawnRequest>();
const hiddenCollectables = new Map<J.EntityId, number>();
const activeProjectiles = new Map<J.EntityId, ProjectileState>();
const nextProjectileAt = new Map<J.EntityId, number>();
const nextZombiePathAt = new Map<J.EntityId, number>();
const nextLookAtAt = new Map<J.EntityId, number>();
const deathGraceUntil = new Map<J.EntityId, number>();
const lastZombieAttackAt = new Map<string, number>();
const lastDeathDebugAt = new Map<string, number>();
const DEBUG_DEATH_ON_COLLIDE = true;
const MIN_DEATH_RESPAWN_SECONDS = 1.1;
const DEATH_RESPAWN_GRACE_SECONDS = 0.75;
let serverTime = 0;

export function initServerSystems() {
    debugDeath("initServerSystems called", { isHost: J.net.isHost });
    if (!J.net.isHost) return;

    J.onGameStart((_worldOptions) => {
        const players = J.getAllPlayers();
        debugDeath("onGameStart", {
            playerIds: players,
            deathEntityIds: J.getAllWithTraits([DeathOnCollideTrait]).map(([entityId]) => entityId),
        });
        defineConfiguredLeaderboards();
        initializeSignalGates();
        initializeMovingPlatforms(0);
        initializeCollectables();
        for (const playerId of players) {
            initializePlayer(playerId);
        }
        runGameStartChains(0);
    });

    J.onPlayerJoin((playerId) => {
        debugDeath("onPlayerJoin", { playerId });
        initializePlayer(playerId);
    });

    J.onPlayerLeave((playerId) => {
        pendingRespawns.delete(playerId);
        deathGraceUntil.delete(playerId);
    });

    J.onEntityCollisionStart(
        { source: [CheckpointTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            handleCheckpoint(sourceId, playerId, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [DeathOnCollideTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            debugDeathCollision("start death->player", sourceId, playerId, false);
            handleDeathCollision(sourceId, playerId, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [PlayerTrait], target: [DeathOnCollideTrait] },
        (playerId, targetId) => {
            debugDeathCollision("start player->death", targetId, playerId, false);
            handleDeathCollision(targetId, playerId, serverTime);
        },
    );

    J.onEntityCollisionPersisted(
        { source: [DeathOnCollideTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            debugDeathCollision("persisted death->player", sourceId, playerId, true);
            handleDeathCollision(sourceId, playerId, serverTime);
        },
    );

    J.onEntityCollisionPersisted(
        { source: [PlayerTrait], target: [DeathOnCollideTrait] },
        (playerId, targetId) => {
            debugDeathCollision("persisted player->death", targetId, playerId, true);
            handleDeathCollision(targetId, playerId, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [DeathOnCollideTrait] },
        (sourceId, targetId) => {
            debugDeathCollision("start death->any", sourceId, targetId, false);
        },
    );

    J.onEntityCollisionStart(
        { target: [DeathOnCollideTrait] },
        (sourceId, targetId) => {
            debugDeathCollision("start any->death", targetId, sourceId, false);
        },
    );

    J.onEntityCollisionPersisted(
        { source: [DeathOnCollideTrait] },
        (sourceId, targetId) => {
            debugDeathCollision("persisted death->any", sourceId, targetId, true);
        },
    );

    J.onEntityCollisionPersisted(
        { target: [DeathOnCollideTrait] },
        (sourceId, targetId) => {
            debugDeathCollision("persisted any->death", targetId, sourceId, true);
        },
    );

    J.onEntityCollisionStart(
        { source: [TimerStartTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            handleTimerStart(sourceId, playerId, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [TimerFinishTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            handleTimerFinish(sourceId, playerId, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [CollectableTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            handleCollectable(sourceId, playerId, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [CollectableAreaTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            handleCollectableGate(sourceId, playerId, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [VelocityImpulseTrait] },
        (sourceId, targetId) => {
            handleVelocityImpulse(sourceId, targetId);
        },
    );

    J.onEntityCollisionStart(
        { source: [GravityAreaTrait] },
        (sourceId, targetId) => {
            handleGravityAreaStart(sourceId, targetId);
        },
    );

    J.onEntityCollisionEnd(
        { source: [GravityAreaTrait] },
        (sourceId, targetId) => {
            handleGravityAreaEnd(sourceId, targetId);
        },
    );

    J.onEntityCollisionStart(
        { source: [SignalSendOnCollisionTrait] },
        (sourceId, targetId) => {
            handleSignalCollision(sourceId, targetId, "start", serverTime);
        },
    );

    J.onEntityCollisionEnd(
        { source: [SignalSendOnCollisionTrait] },
        (sourceId, targetId) => {
            handleSignalCollision(sourceId, targetId, "end", serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [DisappearingPlatformTrait], target: [PlayerTrait] },
        (sourceId) => {
            armDisappearingPlatform(sourceId, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [ZombieTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            handleZombieTouch(sourceId, playerId, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [AvatarOverrideTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            handleAvatarOverrideCollision(sourceId, playerId);
        },
    );

    J.onEntityCollisionStart(
        { source: [DisplayNotificationTrait], target: [PlayerTrait] },
        (sourceId, playerId) => {
            handleNotificationCollision(sourceId, playerId);
        },
    );

    J.onInteractWithEntity(
        { target: [DialogueNPCTrait] },
        (entityId, triggeredBy) => {
            handleDialogueInteract(entityId, triggeredBy);
        },
    );

    J.onInteractWithEntity(
        { target: [DisplayNotificationTrait] },
        (entityId, triggeredBy) => {
            handleNotificationInteract(entityId, triggeredBy);
        },
    );

    J.onInteractWithEntity(
        { target: [ChainTrait] },
        (entityId, triggeredBy) => {
            runChain(entityId, "interact", triggeredBy, serverTime);
        },
    );

    J.onEntityCollisionStart(
        { source: [ChainTrait] },
        (sourceId, targetId) => {
            runChain(sourceId, "collision", targetId, serverTime);
        },
    );

    J.onGameTick((_deltaTime, time) => {
        serverTime = time;
        tickRespawns(time);
        tickMovingPlatforms(time);
        tickDisappearingPlatforms(time);
        tickCollectableRespawns(time);
        tickProjectileSpawners(time);
        tickProjectiles(time);
        tickZombiePathing(time);
        tickNPCLookAt(time);
    });
}

function initializePlayer(playerId: J.EntityId) {
    if (!J.getTrait(playerId, PlayerTrait)) {
        J.setTrait(playerId, PlayerTrait, { score: 0 });
        debugDeath("PlayerTrait applied", { playerId });
    } else {
        debugDeath("PlayerTrait already present", { playerId });
    }

    if (!J.getTrait(playerId, PlayerCollectablesTrait)) {
        J.setTrait(playerId, PlayerCollectablesTrait, {
            groupId: "default",
            score: 0,
            collectedKeys: [],
        });
    }

    if (!J.getTrait(playerId, PlayerTimerTrait)) {
        J.setTrait(playerId, PlayerTimerTrait, {
            timerId: "main",
            running: false,
            showHUD: false,
            startTime: 0,
            elapsedSeconds: 0,
            bestSeconds: 0,
        });
    }

    const spawn = findSpawn();
    const checkpoint = J.getTrait(playerId, PlayerCheckpointTrait);
    J.setTrait(playerId, PlayerCheckpointTrait, {
        checkpointId: checkpoint?.checkpointId ?? -1,
        spawnId: spawn?.entityId ?? -1,
    });

    applyDefaultPermissions(playerId);

    if (spawn) {
        placePlayerAt(playerId, spawn.entityId, spawn.trait.offset, spawn.trait.faceSpawnDirection);
    }
}

function applyDefaultPermissions(playerId: J.EntityId) {
    const first = J.getAllWithTraits([PlayerPermissionsTrait])[0];
    if (!first) return;

    const permissions = first[1];
    J.setPlayerPermissions(playerId, {
        canInteract: permissions.canInteract,
        canFly: permissions.canFly,
        canForceRespawn: permissions.canForceRespawn,
        canUseIndividualBlocks: permissions.canUseIndividualBlocks,
    });
}

function findSpawn() {
    const spawns = J.getAllWithTraits([SpawnTrait])
        .filter(([, trait]) => trait.enabled)
        .sort((a, b) => b[1].priority - a[1].priority);

    const first = spawns[0];
    if (!first) return undefined;

    return { entityId: first[0], trait: first[1] };
}

function placePlayerAt(
    playerId: J.EntityId,
    entityId: J.EntityId,
    offset: J.Vec3,
    faceSpawnDirection = true,
) {
    const target = getPlacementTarget(entityId, offset, faceSpawnDirection);
    if (!target) return;

    J.setEntityPosition(playerId, target.position);
    if (target.quaternion) J.setEntityQuaternion(playerId, target.quaternion);
}

function getPlacementTarget(
    entityId: J.EntityId,
    offset: J.Vec3,
    faceSpawnDirection = true,
) {
    const position = J.getEntityPosition(entityId);
    if (!position) return undefined;

    return {
        position: addVec3(position, offset),
        quaternion: faceSpawnDirection ? J.getEntityQuaternion(entityId) : undefined,
    };
}

function handleCheckpoint(entityId: J.EntityId, playerId: J.EntityId, time: number) {
    const trait = J.getTrait(entityId, CheckpointTrait);
    if (!trait?.enabled || !isGateActive(entityId)) return;

    const current = J.getTrait(playerId, PlayerCheckpointTrait);
    if (current?.checkpointId === entityId) return;

    J.setTrait(playerId, PlayerCheckpointTrait, {
        checkpointId: entityId,
        spawnId: current?.spawnId ?? -1,
    });

    if (trait.sound) J.net.send(PlayLocalSoundCommand, { sound: trait.sound }, playerId);
    emitSignal(trait.signal, entityId, playerId, time);
}

function handleDeathCollision(entityId: J.EntityId, playerId: J.EntityId, time: number) {
    const trait = J.getTrait(entityId, DeathOnCollideTrait);
    const playerTrait = J.getTrait(playerId, PlayerTrait);
    const gateActive = isGateActive(entityId);
    const pendingRespawn = pendingRespawns.has(playerId);
    const alive = J.getCharacterAlive(playerId);
    const immuneUntil = deathGraceUntil.get(playerId) ?? 0;
    const inRespawnGrace = time < immuneUntil;

    debugDeath("handleDeathCollision", {
        deathEntityId: entityId,
        playerId,
        hasDeathTrait: Boolean(trait),
        deathEnabled: trait?.enabled,
        hasPlayerTrait: Boolean(playerTrait),
        gateActive,
        pendingRespawn,
        alive,
        inRespawnGrace,
        immuneUntil,
        time,
    });

    if (!trait?.enabled || !gateActive) return;
    if (pendingRespawn) return;
    if (alive === false) return;
    if (inRespawnGrace) return;

    const respawnAt = time + Math.max(MIN_DEATH_RESPAWN_SECONDS, trait.respawnDelaySeconds);
    pendingRespawns.set(playerId, { at: respawnAt });

    if (trait.sound) J.net.send(PlayLocalSoundCommand, { sound: trait.sound }, playerId);
    if (trait.resetTimer) resetTimer(playerId);
    if (trait.resetCollectables) resetCollectables(playerId);

    J.setCharacterAlive(playerId, false);
    debugDeath("respawn queued", {
        deathEntityId: entityId,
        playerId,
        respawnAt,
        alive: J.getCharacterAlive(playerId),
    });
    emitSignal(trait.signal, entityId, playerId, time);
}

function tickRespawns(time: number) {
    for (const [playerId, request] of pendingRespawns) {
        if (time < request.at) continue;

        respawnPlayer(playerId);
        pendingRespawns.delete(playerId);
        deathGraceUntil.set(playerId, time + DEATH_RESPAWN_GRACE_SECONDS);
    }
}

function respawnPlayer(playerId: J.EntityId) {
    const checkpoint = J.getTrait(playerId, PlayerCheckpointTrait);
    const checkpointId = checkpoint?.checkpointId ?? -1;

    if (checkpointId >= 0) {
        const trait = J.getTrait(checkpointId, CheckpointTrait);
        if (trait?.enabled) {
            respawnPlayerAt(playerId, checkpointId, trait.offset, true, "checkpoint");
            return;
        }
    }

    const spawn = findSpawn();
    if (spawn) {
        respawnPlayerAt(
            playerId,
            spawn.entityId,
            spawn.trait.offset,
            spawn.trait.faceSpawnDirection,
            "spawn",
        );
        return;
    }

    respawnPlayerAtWorldSpawn(playerId, checkpointId);
}

function respawnPlayerAt(
    playerId: J.EntityId,
    entityId: J.EntityId,
    offset: J.Vec3,
    faceSpawnDirection: boolean,
    source: string,
) {
    const target = getPlacementTarget(entityId, offset, faceSpawnDirection);
    if (!target) {
        J.setCharacterAlive(playerId, true);
        debugDeath("respawn target missing position", { playerId, entityId, source });
        return;
    }

    J.setCharacterAlive(playerId, true);
    J.setEntityPosition(playerId, target.position);
    if (target.quaternion) J.setEntityQuaternion(playerId, target.quaternion);
    J.net.sendToAll(RespawnPlayerCommand, {
        playerId,
        position: target.position,
        quaternion: target.quaternion,
    });

    debugDeath("respawn applied", {
        playerId,
        entityId,
        source,
        position: target.position,
        hasQuaternion: Boolean(target.quaternion),
        alive: J.getCharacterAlive(playerId),
    });
}

function respawnPlayerAtWorldSpawn(playerId: J.EntityId, checkpointId: J.EntityId) {
    const spawn = J.getWorldSpawn();

    J.setCharacterAlive(playerId, true);
    J.setEntityPosition(playerId, spawn.position);
    J.net.sendToAll(RespawnPlayerCommand, {
        playerId,
        position: spawn.position,
    });

    debugDeath("respawn applied at world spawn fallback", {
        playerId,
        checkpointId,
        position: spawn.position,
        angle: spawn.angle,
        alive: J.getCharacterAlive(playerId),
    });
}

function handleTimerStart(entityId: J.EntityId, playerId: J.EntityId, time: number) {
    const trait = J.getTrait(entityId, TimerStartTrait);
    if (!trait?.enabled || !isGateActive(entityId)) return;

    if (trait.resetCollectables) resetCollectables(playerId);
    J.setTrait(playerId, PlayerTimerTrait, {
        timerId: trait.timerId,
        running: true,
        showHUD: trait.showHUD,
        startTime: time,
        elapsedSeconds: 0,
        bestSeconds: J.getTrait(playerId, PlayerTimerTrait)?.bestSeconds ?? 0,
    });
    emitSignal(trait.signal, entityId, playerId, time);
}

function handleTimerFinish(entityId: J.EntityId, playerId: J.EntityId, time: number) {
    const trait = J.getTrait(entityId, TimerFinishTrait);
    if (!trait?.enabled || !isGateActive(entityId)) return;

    const timer = J.getTrait(playerId, PlayerTimerTrait);
    if (trait.requireRunningTimer && (!timer || !timer.running)) return;
    if (timer && timer.timerId !== trait.timerId) return;

    const elapsed = timer?.running
        ? Math.max(0, time - timer.startTime)
        : timer?.elapsedSeconds ?? 0;
    const previousBest = timer?.bestSeconds ?? 0;
    const bestSeconds = previousBest > 0 ? Math.min(previousBest, elapsed) : elapsed;

    J.setTrait(playerId, PlayerTimerTrait, {
        timerId: trait.timerId,
        running: trait.stopTimer ? false : Boolean(timer?.running),
        showHUD: timer?.showHUD ?? true,
        startTime: timer?.startTime ?? time,
        elapsedSeconds: elapsed,
        bestSeconds,
    });

    if (trait.sound) J.net.send(PlayLocalSoundCommand, { sound: trait.sound }, playerId);
    if (trait.updateLeaderboard) {
        submitLeaderboardScore(trait.leaderboardId || DEFAULT_TIME_LEADERBOARD, "low", playerId, elapsed);
    }

    emitSignal(trait.signal, entityId, playerId, time);
}

function resetTimer(playerId: J.EntityId) {
    const timer = J.getTrait(playerId, PlayerTimerTrait);
    J.setTrait(playerId, PlayerTimerTrait, {
        timerId: timer?.timerId ?? "main",
        running: false,
        showHUD: false,
        startTime: 0,
        elapsedSeconds: 0,
        bestSeconds: timer?.bestSeconds ?? 0,
    });
}

function handleCollectable(entityId: J.EntityId, playerId: J.EntityId, time: number) {
    const trait = J.getTrait(entityId, CollectableTrait);
    if (!trait?.enabled || !isGateActive(entityId)) return;

    const key = collectableKey(entityId, trait.collectableId);
    const data = J.getTrait(playerId, PlayerCollectablesTrait) ?? {
        groupId: trait.groupId,
        score: 0,
        collectedKeys: [],
    };

    if (data.collectedKeys.includes(key)) return;

    const collectedKeys = [...data.collectedKeys, key];
    J.setTrait(playerId, PlayerCollectablesTrait, {
        groupId: trait.groupId,
        score: data.score + trait.value,
        collectedKeys,
    });

    const player = J.getTrait(playerId, PlayerTrait);
    J.setTrait(playerId, PlayerTrait, {
        score: (player?.score ?? 0) + trait.value,
    });

    if (trait.sound) J.net.send(PlayLocalSoundCommand, { sound: trait.sound }, playerId);
    emitSignal(trait.signal, entityId, playerId, time);

    if (trait.hideOnCollect) {
        J.setEntityVisible(entityId, false);
        J.setEntityPhysicsEnabled(entityId, false);
    }

    if (trait.removeOnCollect && trait.respawnSeconds <= 0) {
        J.removeEntity(entityId);
    } else if (trait.respawnSeconds > 0) {
        hiddenCollectables.set(entityId, time + trait.respawnSeconds);
    }
}

function tickCollectableRespawns(time: number) {
    for (const [entityId, respawnAt] of hiddenCollectables) {
        if (time < respawnAt) continue;

        J.setEntityVisible(entityId, true);
        J.setEntityPhysicsEnabled(entityId, true);
        hiddenCollectables.delete(entityId);
    }
}

function initializeCollectables() {
    for (const [entityId] of J.getAllWithTraits([CollectableTrait])) {
        J.setEntityVisible(entityId, true);
        J.setEntityPhysicsEnabled(entityId, true);
    }
}

function collectableKey(entityId: J.EntityId, collectableId: string) {
    return collectableId || `${entityId}`;
}

function resetCollectables(playerId: J.EntityId) {
    const data = J.getTrait(playerId, PlayerCollectablesTrait);
    J.setTrait(playerId, PlayerCollectablesTrait, {
        groupId: data?.groupId ?? "default",
        score: 0,
        collectedKeys: [],
    });
}

function handleCollectableGate(entityId: J.EntityId, playerId: J.EntityId, time: number) {
    const trait = J.getTrait(entityId, CollectableAreaTrait);
    if (!trait?.enabled || !isGateActive(entityId)) return;

    const data = J.getTrait(playerId, PlayerCollectablesTrait);
    if (!data || data.groupId !== trait.groupId) return;

    const targetScore = trait.requireAll
        ? J.getAllWithTraits([CollectableTrait])
              .filter(([, collectable]) => collectable.groupId === trait.groupId)
              .reduce((sum, [, collectable]) => sum + collectable.value, 0)
        : trait.minimumScore;

    if (data.score < targetScore) return;

    if (trait.sound) J.net.send(PlayLocalSoundCommand, { sound: trait.sound }, playerId);
    emitSignal(trait.unlockSignal, entityId, playerId, time);
}

function handleVelocityImpulse(sourceId: J.EntityId, targetId: J.EntityId) {
    const trait = J.getTrait(sourceId, VelocityImpulseTrait);
    if (!trait?.enabled || !isGateActive(sourceId)) return;

    if (trait.additive) {
        J.addEntityVelocity(targetId, trait.velocity, trait.predictable);
    } else {
        J.setEntityVelocity(targetId, trait.velocity, trait.predictable);
    }

    if (trait.sound) {
        J.net.sendToAll(PlaySpatialSoundCommand, {
            sound: trait.sound,
            entityId: sourceId,
        });
    }
}

function handleGravityAreaStart(sourceId: J.EntityId, targetId: J.EntityId) {
    const trait = J.getTrait(sourceId, GravityAreaTrait);
    if (!trait?.enabled || !isGateActive(sourceId)) return;
    if (trait.target === "player" && !isPlayer(targetId)) return;

    J.setEntityGravityFactor(targetId, trait.gravityFactor);
}

function handleGravityAreaEnd(sourceId: J.EntityId, targetId: J.EntityId) {
    const trait = J.getTrait(sourceId, GravityAreaTrait);
    if (!trait?.enabled) return;
    if (trait.target === "player" && !isPlayer(targetId)) return;

    J.setEntityGravityFactor(targetId, 1);
}

function handleSignalCollision(
    sourceId: J.EntityId,
    targetId: J.EntityId,
    sendOn: string,
    time: number,
) {
    const trait = J.getTrait(sourceId, SignalSendOnCollisionTrait);
    if (!trait?.enabled || !isGateActive(sourceId)) return;
    if (trait.sendOn !== sendOn) return;
    if (trait.target === "player" && !isPlayer(targetId)) return;

    emitSignal(trait.signal, sourceId, targetId, time);
}

function defineConfiguredLeaderboards() {
    getLeaderboardHandle(DEFAULT_TIME_LEADERBOARD, "low");

    for (const [, trait] of J.getAllWithTraits([LeaderboardSettingsTrait])) {
        getLeaderboardHandle(trait.leaderboardId, trait.mode);
    }

    for (const [, trait] of J.getAllWithTraits([LeaderboardTrait])) {
        getLeaderboardHandle(trait.leaderboardId, trait.mode);
    }
}

function getLeaderboardHandle(id: string, mode: string) {
    const normalizedMode: "lowest" | "highest" =
        mode === "low" ? "lowest" : "highest";
    const key = `${id}:${normalizedMode}`;
    const existing = leaderboardHandles.get(key);
    if (existing) return existing;

    const handle = J.leaderboards.defineLeaderboard(id, { mode: normalizedMode });
    leaderboardHandles.set(key, handle);
    return handle;
}

function submitLeaderboardScore(
    id: string,
    mode: string,
    playerId: J.EntityId,
    score: number,
) {
    const handle = getLeaderboardHandle(id, mode);
    J.leaderboards.getPlayerScore(handle, playerId).then((entry) => {
        const shouldSubmit =
            !entry ||
            (mode === "low" ? score < entry.score : score > entry.score);
        if (!shouldSubmit) return;

        J.leaderboards.setPlayerScore(handle, playerId, score);
    });
}

function initializeSignalGates() {
    for (const [entityId, trait] of J.getAllWithTraits([EnableBySignalTrait])) {
        J.setTrait(entityId, EnableBySignalTrait, {
            ...trait,
            active: trait.startsEnabled,
        });
    }
}

function isGateActive(entityId: J.EntityId) {
    const gate = J.getTrait(entityId, EnableBySignalTrait);
    return !gate || gate.active;
}

function emitSignal(
    signal: string,
    sourceId: J.EntityId,
    triggeredBy: J.EntityId | undefined,
    time: number,
) {
    if (!signal) return;

    for (const [entityId, gate] of J.getAllWithTraits([EnableBySignalTrait])) {
        if (gate.signal !== signal) continue;

        const active =
            gate.mode === "enable"
                ? true
                : gate.mode === "disable"
                  ? false
                  : !gate.active;

        J.setTrait(entityId, EnableBySignalTrait, { ...gate, active });
        J.setEntityVisible(entityId, active);
        J.setEntityPhysicsEnabled(entityId, active);
    }

    for (const [entityId, trait] of J.getAllWithTraits([ChainTrait])) {
        if (trait.trigger === "signal" && trait.inputSignal === signal) {
            runChain(entityId, "signal", triggeredBy, time);
        }
    }

    emitBuiltInSignal(signal, { sourceId, triggeredBy, time });
    J.net.sendToAll(BuiltInSignalCommand, { signal, sourceId, triggeredBy, time });
}

function runGameStartChains(time: number) {
    for (const [entityId, trait] of J.getAllWithTraits([ChainTrait])) {
        if (trait.trigger !== "gameStart") continue;
        runChain(entityId, "gameStart", undefined, time);
    }
}

function runChain(
    entityId: J.EntityId,
    trigger: string,
    triggeredBy: J.EntityId | undefined,
    time: number,
) {
    const trait = J.getTrait(entityId, ChainTrait);
    if (!trait?.enabled || trait.trigger !== trigger) return;

    if (trait.action === "emitSignal") {
        emitSignal(trait.outputSignal, entityId, triggeredBy, time);
        return;
    }

    if (trait.action === "removeSelf") {
        J.removeEntity(entityId);
    }
}

function initializeMovingPlatforms(time: number) {
    for (const [entityId] of J.getAllWithTraits([MovingPlatformTrait])) {
        const position = J.getEntityPosition(entityId);
        const quaternion = J.getEntityQuaternion(entityId);
        if (!position || !quaternion) continue;

        movingPlatforms.set(entityId, { origin: position, quaternion, startTime: time });
        J.updatePropPhysicsProperties(entityId, {
            motionType: J.MOTION_TYPE_KINEMATIC,
            gravityFactor: 0,
        });
    }
}

function tickMovingPlatforms(time: number) {
    for (const [entityId, trait] of J.getAllWithTraits([MovingPlatformTrait])) {
        if (!trait.enabled || !isGateActive(entityId)) continue;

        let state = movingPlatforms.get(entityId);
        if (!state) {
            const origin = J.getEntityPosition(entityId);
            const quaternion = J.getEntityQuaternion(entityId);
            if (!origin || !quaternion) continue;
            state = { origin, quaternion, startTime: time };
            movingPlatforms.set(entityId, state);
        }

        const duration = Math.max(0.1, trait.durationSeconds);
        const wait = Math.max(0, trait.waitSeconds);
        const cycle = duration + wait;
        const elapsed = (time - state.startTime) % (trait.pingPong ? cycle * 2 : cycle);
        const reverse = trait.pingPong && elapsed > cycle;
        const cycleTime = reverse ? elapsed - cycle : elapsed;
        const travelTime = Math.min(duration, cycleTime);
        const normalized = travelTime / duration;
        const t = reverse ? 1 - normalized : normalized;
        const start = trait.startAtEnd ? addVec3(state.origin, trait.offset) : state.origin;
        const end = trait.startAtEnd ? state.origin : addVec3(state.origin, trait.offset);

        J.moveKinematicEntity(entityId, lerpVec3(start, end, t), state.quaternion);
    }
}

function armDisappearingPlatform(entityId: J.EntityId, time: number) {
    const trait = J.getTrait(entityId, DisappearingPlatformTrait);
    if (!trait?.enabled || !isGateActive(entityId)) return;

    const existing = disappearingPlatforms.get(entityId);
    if (existing?.mode === "armed" || existing?.mode === "hidden") return;

    const position = J.getEntityPosition(entityId);
    const quaternion = J.getEntityQuaternion(entityId);
    if (!position || !quaternion) return;

    disappearingPlatforms.set(entityId, {
        mode: "armed",
        at: time + trait.disappearAfterSeconds,
        position,
        quaternion,
    });
}

function tickDisappearingPlatforms(time: number) {
    for (const [entityId, state] of disappearingPlatforms) {
        const trait = J.getTrait(entityId, DisappearingPlatformTrait);
        if (!trait) {
            disappearingPlatforms.delete(entityId);
            continue;
        }

        if (state.mode === "armed" && time >= state.at) {
            J.setEntityVisible(entityId, false);
            J.setEntityPhysicsEnabled(entityId, false);
            if (trait.sound) {
                J.net.sendToAll(PlaySpatialSoundCommand, {
                    sound: trait.sound,
                    entityId,
                });
            }

            disappearingPlatforms.set(entityId, {
                ...state,
                mode: "hidden",
                at: time + trait.respawnAfterSeconds,
            });
            continue;
        }

        if (state.mode === "hidden" && time >= state.at) {
            J.setEntityPosition(entityId, state.position);
            J.setEntityQuaternion(entityId, state.quaternion);
            J.setEntityVisible(entityId, true);
            J.setEntityPhysicsEnabled(entityId, true);
            disappearingPlatforms.delete(entityId);
        }
    }
}

function tickProjectileSpawners(time: number) {
    for (const [entityId, trait] of J.getAllWithTraits([ProjectileSpawnerTrait])) {
        if (!trait.enabled || !isGateActive(entityId) || !trait.projectile) continue;

        const nextAt = nextProjectileAt.get(entityId);
        if (nextAt === undefined) {
            nextProjectileAt.set(entityId, time + trait.startDelaySeconds);
            continue;
        }
        if (time < nextAt) continue;

        const position = J.getEntityPosition(entityId);
        if (!position) continue;

        const direction = normalizeVec3(trait.direction);
        const projectile = J.spawnProp(trait.projectile);
        J.setEntityPosition(projectile, addVec3(position, scaleVec3(direction, 1.2)));
        J.setEntityQuaternion(projectile, yawQuatFromDirection(direction));
        J.setEntityScale(projectile, trait.scale);
        J.updatePropPhysicsProperties(projectile, {
            motionType: J.MOTION_TYPE_DYNAMIC,
            gravityFactor: 0,
        });
        J.setEntityVelocity(projectile, scaleVec3(direction, trait.speed));
        activeProjectiles.set(projectile, { removeAt: time + trait.lifetimeSeconds });

        if (trait.sound) {
            J.net.sendToAll(PlaySpatialSoundCommand, {
                sound: trait.sound,
                entityId,
            });
        }
        nextProjectileAt.set(entityId, time + trait.fireEverySeconds);
    }
}

function tickProjectiles(time: number) {
    for (const [entityId, state] of activeProjectiles) {
        if (time < state.removeAt) continue;

        J.removeEntity(entityId);
        activeProjectiles.delete(entityId);
    }
}

function tickZombiePathing(time: number) {
    const players = J.getAllPlayers();
    if (players.length === 0) return;

    for (const [entityId, trait] of J.getAllWithTraits([ZombieTrait])) {
        if (!trait.enabled || !isGateActive(entityId)) continue;

        const nextAt = nextZombiePathAt.get(entityId) ?? 0;
        if (time < nextAt) continue;
        nextZombiePathAt.set(entityId, time + trait.repathSeconds);

        const zombiePos = J.getEntityPosition(entityId);
        if (!zombiePos) continue;

        let closestPlayer: J.EntityId | undefined;
        let closestDistance = trait.detectRange * trait.detectRange;

        for (const playerId of players) {
            const playerPos = J.getEntityPosition(playerId);
            if (!playerPos) continue;

            const distance = distanceSquared(zombiePos, playerPos);
            if (distance > closestDistance) continue;

            closestDistance = distance;
            closestPlayer = playerId;
        }

        if (closestPlayer === undefined) {
            J.clearCharacterMoveTarget(entityId);
            continue;
        }

        const targetPos = J.getEntityPosition(closestPlayer);
        if (!targetPos) continue;

        if (closestDistance <= trait.attackRange * trait.attackRange) {
            handleZombieTouch(entityId, closestPlayer, time);
            continue;
        }

        const path = J.findPath(zombiePos, targetPos, trait.searchSize);
        J.setCharacterMoveTarget(entityId, path.success && path.path.length > 0 ? path.path : [targetPos]);
    }
}

function handleZombieTouch(entityId: J.EntityId, playerId: J.EntityId, time: number) {
    const trait = J.getTrait(entityId, ZombieTrait);
    if (!trait?.enabled || !trait.killOnTouch) return;

    const key = `${entityId}:${playerId}`;
    const lastAttack = lastZombieAttackAt.get(key) ?? -1000;
    if (time - lastAttack < trait.damageCooldownSeconds) return;

    lastZombieAttackAt.set(key, time);
    pendingRespawns.set(playerId, { at: time });
}

function tickNPCLookAt(time: number) {
    const players = J.getAllPlayers();
    if (players.length === 0) return;

    for (const [entityId, trait] of J.getAllWithTraits([NPCLookAtNearestPlayerTrait])) {
        if (!trait.enabled || !isGateActive(entityId)) continue;

        const nextAt = nextLookAtAt.get(entityId) ?? 0;
        if (time < nextAt) continue;
        nextLookAtAt.set(entityId, time + trait.updateSeconds);

        const npcPos = J.getEntityPosition(entityId);
        if (!npcPos) continue;

        let closestPosition: J.Vec3 | undefined;
        let closestDistance = trait.range * trait.range;

        for (const playerId of players) {
            const playerPos = J.getEntityPosition(playerId);
            if (!playerPos) continue;

            const distance = distanceSquared(npcPos, playerPos);
            if (distance > closestDistance) continue;

            closestDistance = distance;
            closestPosition = playerPos;
        }

        if (!closestPosition) continue;
        J.setCharacterLookAtTarget(entityId, closestPosition);
    }
}

function handleAvatarOverrideCollision(sourceId: J.EntityId, playerId: J.EntityId) {
    const trait = J.getTrait(sourceId, AvatarOverrideTrait);
    if (!trait?.enabled || trait.applyTo !== "collidingPlayer") return;

    const current = J.getCharacterAvatar(playerId);
    if (!current) return;

    const avatar = JSON.parse(JSON.stringify(current)) as J.CharacterAvatarConfig;
    if (trait.skinColorPrimary) avatar.skinColorPrimary = trait.skinColorPrimary;
    if (trait.skinColorSecondary) avatar.skinColorSecondary = trait.skinColorSecondary;
    if (avatar.face && trait.mouthId) avatar.face.mouthId = trait.mouthId;
    if (avatar.anim && trait.idleAnimation) {
        avatar.anim.idle = toAvatarAnimationId(trait.idleAnimation);
    }
    if (avatar.anim && trait.runAnimation) {
        avatar.anim.run = toAvatarAnimationId(trait.runAnimation);
    }

    J.setCharacterAvatarByConfig(playerId, avatar);
}

function handleNotificationCollision(sourceId: J.EntityId, playerId: J.EntityId) {
    const trait = J.getTrait(sourceId, DisplayNotificationTrait);
    if (!trait?.enabled || trait.trigger !== "collision") return;

    J.net.send(
        ShowNotificationCommand,
        {
            message: trait.message,
            durationSeconds: trait.durationSeconds,
            sound: trait.sound,
        },
        playerId,
    );
}

function handleNotificationInteract(entityId: J.EntityId, playerId: J.EntityId) {
    const trait = J.getTrait(entityId, DisplayNotificationTrait);
    if (!trait?.enabled || trait.trigger !== "interact") return;

    J.net.send(
        ShowNotificationCommand,
        {
            message: trait.message,
            durationSeconds: trait.durationSeconds,
            sound: trait.sound,
        },
        playerId,
    );
}

function debugDeathCollision(
    label: string,
    deathEntityId: J.EntityId,
    otherEntityId: J.EntityId,
    throttle: boolean,
) {
    const payload = {
        deathEntityId,
        otherEntityId,
        otherHasPlayerTrait: Boolean(J.getTrait(otherEntityId, PlayerTrait)),
        deathTrait: J.getTrait(deathEntityId, DeathOnCollideTrait),
        time: serverTime,
    };

    if (throttle) {
        debugDeathThrottled(`${label}:${deathEntityId}:${otherEntityId}`, label, payload, 1);
        return;
    }

    debugDeath(label, payload);
}

function debugDeathThrottled(
    key: string,
    label: string,
    payload: Record<string, unknown>,
    intervalSeconds: number,
) {
    const lastAt = lastDeathDebugAt.get(key) ?? -Infinity;
    if (serverTime - lastAt < intervalSeconds) return;

    lastDeathDebugAt.set(key, serverTime);
    debugDeath(label, payload);
}

function debugDeath(label: string, payload?: Record<string, unknown>) {
    if (!DEBUG_DEATH_ON_COLLIDE) return;

    if (payload) {
        console.log(`[template death debug] ${label}`, payload);
    } else {
        console.log(`[template death debug] ${label}`);
    }
}

function handleDialogueInteract(entityId: J.EntityId, playerId: J.EntityId) {
    const trait = J.getTrait(entityId, DialogueNPCTrait);
    if (!trait?.enabled || !isGateActive(entityId)) return;

    const npcPosition = J.getEntityPosition(entityId);
    const playerPosition = J.getEntityPosition(playerId);
    if (!npcPosition || !playerPosition) return;
    if (distanceSquared(npcPosition, playerPosition) > trait.range * trait.range) return;

    J.net.send(
        OpenDialogueCommand,
        {
            npcId: entityId,
            title: trait.title,
            lines: trait.lines,
            animation: trait.animation,
            animationMode:
                trait.animationMode === "loop" || trait.animationMode === "hold"
                    ? trait.animationMode
                    : "once",
            sound: trait.sound,
        },
        playerId,
    );
}

function isPlayer(entityId: J.EntityId) {
    return Boolean(J.getTrait(entityId, PlayerTrait));
}

function toAvatarAnimationId(
    value: string | null | undefined,
): NonNullable<J.CharacterAvatarConfig["anim"]>["idle"] {
    return value as NonNullable<J.CharacterAvatarConfig["anim"]>["idle"];
}
