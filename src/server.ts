import * as J from "jamango";
import "./traits";
import { setInitialMovementSettings } from "./config";
import { initServerSystems } from "./server/systems";
import { initVehicleSystem } from "./shared/vehicle";
import { HeldItemTrait } from "./traits";

if (J.net.isHost) {
  initServerSystems();
  initVehicleSystem();

  J.onPlayerJoin((playerId) => {
    setInitialMovementSettings(playerId);

    // Example holding item.
    J.setTrait(playerId, HeldItemTrait, {
      enabled: true,
      // source is a discriminated union: { type: "item", item } for a built-in
      // GLB, or { type: "prop", prop } for a prop asset.
      source: { type: "item", item: "item_smg" }, // item: any value from the dropdown
      slot: "handRight",
      holdPose: "items_fightTwoHanded_idle_over",
      firstPerson: true,
      position: [0, 0, 0], // third-person offset (tune per item)
      rotation: [-90, 0, 0],
      scale: 1.3,
      fpPosition: [0.5, -0.7, -0.7], // first-person offset (separate!)
      fpRotation: [0, 0, 0],
      fpScale: 1,
    });
  });
}
