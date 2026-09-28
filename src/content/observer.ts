export interface StepChangeEvent {
  stepIndex: number;
  newFieldsCount: number;
  url: string;
}

export class SPAObserver {
  private observer: MutationObserver | null = null;
  private lastUrl: string = location.href;
  private lastFieldSignatureCount: number = 0;
  private debounceTimer: number | null = null;
  private onStepChange?: (event: StepChangeEvent) => void;

  public start(onStepChange: (event: StepChangeEvent) => void) {
    this.onStepChange = onStepChange;
    this.lastUrl = location.href;
    this.lastFieldSignatureCount = this.countInputs();

    // Observe URL changes (History API pushState / replaceState)
    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;

    history.pushState = (...args) => {
      originalPushState.apply(history, args);
      this.handleUrlChange();
    };

    history.replaceState = (...args) => {
      originalReplaceState.apply(history, args);
      this.handleUrlChange();
    };

    window.addEventListener('popstate', () => this.handleUrlChange());

    // Observe DOM mutations for step changes without URL change
    this.observer = new MutationObserver(() => {
      if (this.debounceTimer) window.clearTimeout(this.debounceTimer);
      this.debounceTimer = window.setTimeout(() => {
        this.checkDomStepChange();
      }, 500);
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  public stop() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }

  private handleUrlChange() {
    if (location.href !== this.lastUrl) {
      this.lastUrl = location.href;
      this.triggerChange();
    }
  }

  private checkDomStepChange() {
    const currentCount = this.countInputs();
    // If input count changed significantly (> 2 new inputs or input set replaced)
    if (Math.abs(currentCount - this.lastFieldSignatureCount) > 2) {
      this.lastFieldSignatureCount = currentCount;
      this.triggerChange();
    }
  }

  private countInputs(): number {
    return document.querySelectorAll('input:not([type="hidden"]), select, textarea').length;
  }

  private triggerChange() {
    if (this.onStepChange) {
      this.onStepChange({
        stepIndex: 1,
        newFieldsCount: this.countInputs(),
        url: location.href,
      });
    }
  }
}
