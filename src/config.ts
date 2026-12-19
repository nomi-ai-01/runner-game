export const C = {
  LANES: [-2.6, 0, 2.6], // v143: wider tracks, wider trains // v81: tracks 15 % closer together (was 2.6 m apart)
  LANE_W: 2.6,
  TRAIN_K: 1.03, // v88: trains are 3 % wider than a lane-sized object (a neighbour overlaps by only 6 cm)
  LANE_K: 2.6 / 2.6, // every lane-sized object (train, container, ramp, barrier) is made this much narrower so neighbours never touch
  COIN_GAP: 1.4, // metres between coins on the ground (was 1.7)
  COIN_GAP_UP: 1.8, // metres between coins on roofs / bridges (was 2.2)
  OUTER_X: 7.4, // x of the decorative outer tracks: just outside the poles (5.2 m) and the footbridge pillars (5.8 m), in front of the buildings (8.6 m)

  SEG_LEN: 24,
  SEG_COUNT: 8,
  SPAWN_DIST: 140,

  BASE_SPEED: 20,
  MAX_SPEED: 52, // v28 (was 42)
  RAMP: 0.32, // v28 (was 0.2): faster and faster  // m/s gained per second

  GRAVITY: 26,
  JUMP_V: 10.2,
  SLIDE_T: 1.0,

  FLOOR_Y: 0.2, // top of the sleepers: where the character's feet really stand
  PLAYER_H: 1.7,
  VISUAL_H: 2.3, // drawn height of the boy (hitbox stays PLAYER_H)
  OUTER_TRACKS: true, // two more tracks beside the three lanes with trains passing close to the camera (decoration only, nothing to hit). false = three tracks only
  SLIDE_H: 0.75,
  PLAYER_HW: 0.36,
  PLAYER_HD: 0.3,
} as const;
