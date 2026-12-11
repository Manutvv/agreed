/**
 * The standard list of circumstances from the European accident report
 * form (yhteenajoilmoitus). Each driver ticks the ones that applied to
 * their own vehicle. The server stores the numbers (0–16), not the text.
 */
export const CIRCUMSTANCES = [
  'Was parked or stopped',
  'Was leaving a parking space or opening a door',
  'Was entering a parking space',
  'Was coming out of a car park, private ground or a dirt road',
  'Was entering a car park, private ground or a dirt road',
  'Was entering a roundabout',
  'Was driving in a roundabout',
  'Hit the back of the other vehicle (same direction, same lane)',
  'Was going the same direction, in a different lane',
  'Was changing lanes',
  'Was overtaking',
  'Was turning right',
  'Was turning left',
  'Was reversing',
  'Was driving into the lane for oncoming traffic',
  'Was coming from the right (at a junction)',
  'Did not see a give-way sign or a red light',
];
