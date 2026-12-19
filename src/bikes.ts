import { gold } from './economy';
/**
 * Motorbikes you can buy with gold bars (files: public/models/bikes/, ONE small vertex-coloured mesh each, ~9k triangles).
 * Every model is 2.1 m long (front = -Z, wheels on y = 0, centred); the anchors below are in that 2.1 m frame and are scaled with the bike
 * (it is drawn BIKE_LENGTH long). seat = where the rider's hips go, grip = right handlebar grip (the left one is mirrored),
 * peg = right foot peg. `speed` = how much faster the run gets while this bike is ridden. Credits: CREDITS.md.
 */
export interface BikeDef {
  id: string;
  name: string;
  file: string;
  price: number; // gold bars
  speed: number;
  seat: [number, number, number];
  grip: [number, number, number];
  peg: [number, number, number];
}
export const BIKE_LENGTH = 2.7;
export const BIKES: BikeDef[] = []; // v136: motorbikes removed from the game (only skateboards / hoverboards are left)
export const bikeDef = (id: string | undefined) => BIKES.find((b) => b.id === id);
