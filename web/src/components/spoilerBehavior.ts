export interface SpoilerState {
  revealed: boolean;
  hovered: boolean;
}

export const INITIAL_SPOILER_STATE: SpoilerState = {
  revealed: false,
  hovered: false,
};

export function isSpoilerShown(state: SpoilerState): boolean {
  return state.revealed || state.hovered;
}

export function onSpoilerPointerEnter(state: SpoilerState, pointerType: string): SpoilerState {
  if (pointerType !== "mouse") {
    return state;
  }
  return state.hovered ? state : { ...state, hovered: true };
}

export function onSpoilerPointerLeave(state: SpoilerState, pointerType: string): SpoilerState {
  if (pointerType !== "mouse") {
    return state;
  }
  return state.hovered ? { ...state, hovered: false } : state;
}

export function onSpoilerClickCapture(state: SpoilerState): {
  nextState: SpoilerState;
  blockNavigation: boolean;
} {
  if (!isSpoilerShown(state)) {
    return {
      nextState: { ...state, revealed: true },
      blockNavigation: true,
    };
  }
  return {
    nextState: state,
    blockNavigation: false,
  };
}

export function onSpoilerClick(state: SpoilerState, clickedLink: boolean): SpoilerState {
  if (clickedLink) {
    return state.revealed ? state : { ...state, revealed: true };
  }
  return { ...state, revealed: !state.revealed };
}
