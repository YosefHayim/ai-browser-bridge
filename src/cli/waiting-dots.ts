// Draws a 3 by 3 dot spinner while the terminal waits for ChatGPT.
// The same nine dots light up in a loop, then the drawing is removed.

import { cursorTo, moveCursor } from "node:readline";

const dotPath = [0, 1, 2, 5, 8, 7, 6, 3, 4];
const frameMilliseconds = 80;
const hideCursor = "\u001B[?25l";
const showCursor = "\u001B[?25h";
const deleteThreeRows = "\u001B[3M";

export class WaitingDots {
  private frameIndex = 0;
  private drawn = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly output: NodeJS.WriteStream;

  constructor(output?: NodeJS.WriteStream) {
    this.output = process.stdout;

    if (output != null) this.output = output;
  }

  start(): void {
    if (this.timer != null) return;
    if (this.output.isTTY != true) return;

    this.output.write(hideCursor);
    this.paint();
    this.timer = setInterval(showNextFrame, frameMilliseconds);
    this.timer.unref();

    const dots = this;

    function showNextFrame(): void {
      dots.frameIndex += 1;
      dots.paint();
    }
  }

  stop(): void {
    if (this.timer != null) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    if (this.drawn == false) return;

    moveCursor(this.output, 0, -2);
    cursorTo(this.output, 0);
    this.output.write(deleteThreeRows);
    this.output.write(showCursor);
    this.drawn = false;
    this.frameIndex = 0;
  }

  private paint(): void {
    if (this.drawn) moveCursor(this.output, 0, -2);

    cursorTo(this.output, 0);
    this.output.write(dotPicture(this.frameIndex));
    this.drawn = true;
  }
}

function dotPicture(step: number): string {
  const lit = new Set<number>();
  const pathLength = dotPath.length;
  var offset = 0;
  var cell = 0;

  while (offset < 3) {
    const place = dotPath[(step + offset) % pathLength];

    if (place != null) lit.add(place);

    offset += 1;
  }

  const rows: string[] = [];

  while (cell < 9) {
    const left = dotAt(lit, cell);
    const center = dotAt(lit, cell + 1);
    const right = dotAt(lit, cell + 2);

    rows.push(`${left} ${center} ${right}`);
    cell += 3;
  }

  return rows.join("\n");
}

function dotAt(lit: Set<number>, cell: number): string {
  if (lit.has(cell)) return "●";

  return "·";
}
