export interface ChromeTab {
  url(): string;
  goto(url: string): Promise<void>;
  count(selector: string): Promise<number>;
  fill(selectors: readonly string[], prompt: string): Promise<boolean>;
  clickFirst(selectors: readonly string[]): Promise<boolean>;
  pressEnter(): Promise<void>;
  evaluate<Expected>(browserFunction: () => Expected): Promise<Expected>;
  close(): Promise<void>;
}

export interface ChromeProfileController {
  findOrOpenPage(urlPrefix: string): Promise<ChromeTab>;
  openPage(url: string): Promise<ChromeTab>;
  disconnect(): Promise<void>;
}

export interface CdpConnectionSettings {
  cdpUrl?: string;
  debugPort?: number;
}
