// Keeps the calls for one site in line, one turn at a time. An ask in its own
// tab passes its turn once its prompt is sent, so the next call can start while
// that reply comes in. Seats cap how many of those tabs one site has at once.

// One call's place in its site's line.
export interface LaneTurn {
  // Lets the next call in line start. Calling it again does nothing.
  passTurn(): void;
  // Passes the turn if it was not passed yet, and frees the call's seat.
  finish(): void;
}

export class SiteLanes {
  private readonly seatLimit: number;
  // The newest turn in each site's line. A new call waits for it to end.
  private readonly lastTurns = new Map<string, Promise<void>>();
  private readonly seatCounts = new Map<string, number>();
  private readonly seatWaiters = new Map<string, Array<() => void>>();

  constructor(seatLimit: number) {
    this.seatLimit = seatLimit;
  }

  // A call that needs a seat takes it before joining the line, so a call
  // waiting for a seat never holds up the calls behind it.
  async takeTurn(laneName: string, needsSeat: boolean): Promise<LaneTurn> {
    if (needsSeat) {
      await this.takeSeat(laneName);
    }

    const previousTurn = this.lastTurns.get(laneName) ?? Promise.resolve();
    let endTurn = markTurnEnded;
    const turn = new Promise<void>(function startTurn(resolve) {
      endTurn = resolve;
    });

    this.lastTurns.set(laneName, turn);

    await previousTurn;

    const siteLanes = this;
    let hasPassedTurn = false;
    let hasFinished = false;

    function passTurn(): void {
      if (hasPassedTurn) {
        return;
      }

      hasPassedTurn = true;
      endTurn();

      const isLastTurn = siteLanes.lastTurns.get(laneName) == turn;

      if (isLastTurn) {
        siteLanes.lastTurns.delete(laneName);
      }
    }

    function finish(): void {
      passTurn();

      if (hasFinished) {
        return;
      }

      hasFinished = true;

      if (needsSeat) {
        siteLanes.releaseSeat(laneName);
      }
    }

    return { passTurn, finish };
  }

  private async takeSeat(laneName: string): Promise<void> {
    const seatCount = this.seatCounts.get(laneName) ?? 0;
    const hasFreeSeat = seatCount < this.seatLimit;

    if (hasFreeSeat) {
      this.seatCounts.set(laneName, seatCount + 1);
      return;
    }

    let waiters = this.seatWaiters.get(laneName);

    if (waiters == null) {
      waiters = [];
      this.seatWaiters.set(laneName, waiters);
    }

    const laneWaiters = waiters;

    await new Promise<void>(function waitForSeat(resolve) {
      laneWaiters.push(resolve);
    });
  }

  // A freed seat goes straight to the call that waited longest, so the count
  // stays the same. With no one waiting, the count goes down.
  private releaseSeat(laneName: string): void {
    const waiters = this.seatWaiters.get(laneName);
    const nextWaiter = waiters?.shift();
    const hasNoMoreWaiters = waiters != null && waiters.length == 0;

    if (hasNoMoreWaiters) {
      this.seatWaiters.delete(laneName);
    }

    if (nextWaiter != null) {
      nextWaiter();
      return;
    }

    const seatCount = (this.seatCounts.get(laneName) ?? 1) - 1;
    const hasNoSeatsTaken = seatCount <= 0;

    if (hasNoSeatsTaken) {
      this.seatCounts.delete(laneName);
      return;
    }

    this.seatCounts.set(laneName, seatCount);
  }
}

function markTurnEnded(): void {}
