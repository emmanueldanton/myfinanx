import { describe, it, expect } from 'vitest';
import { shouldOpen, clampOffset, ACTIONS_W } from '../src/ui/row-swipe.js';

describe('glissement d\'une ligne de transaction', () => {
  it('ouvre les actions après un glissement franc vers la gauche', () => {
    expect(shouldOpen(false, -90)).toBe(true);
  });
  it('reste fermée après un petit glissement', () => {
    expect(shouldOpen(false, -30)).toBe(false);
  });
  it('se referme quand on glisse une ligne ouverte vers la droite', () => {
    expect(shouldOpen(true, 90)).toBe(false);
  });
  it('reste ouverte après un léger mouvement vers la droite', () => {
    expect(shouldOpen(true, 20)).toBe(true);
  });
  it('suit la largeur réelle des actions sur une carte étroite', () => {
    expect(clampOffset(-500, 150)).toBe(-150);
    expect(shouldOpen(false, -70, 150)).toBe(true);
    expect(shouldOpen(false, -50, 150)).toBe(false);
  });
  it('ne dépasse jamais la largeur des actions ni ne part à droite', () => {
    expect(clampOffset(-500)).toBe(-ACTIONS_W);
    expect(clampOffset(40)).toBe(0);
    expect(clampOffset(-60)).toBe(-60);
  });
});
