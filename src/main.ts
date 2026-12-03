import "./styles/main.css";
import { Game } from "./core/Game";

const appRoot = document.querySelector<HTMLElement>("#app");
if (!appRoot) {
  throw new Error("Application root #app was not found.");
}

const container: HTMLElement = appRoot;
const game = new Game(container);

async function bootstrap(): Promise<void> {
  try {
    await game.init();
    window.addEventListener("pagehide", (event: PageTransitionEvent) => {
      if (event.persisted) {
        game.pause();
      } else {
        game.dispose();
      }
    });
  } catch (error: unknown) {
    game.dispose();
    const message = error instanceof Error ? error.message : "Unknown initialization error.";
    container.innerHTML = `
      <main class="fatal-error">
        <div>
          <h1>无法启动 UnchartedPath</h1>
          <p>请确认浏览器已启用 WebGL 与硬件加速，然后重新打开此文件。</p>
          <p data-error-message></p>
        </div>
      </main>
    `;
    const errorMessage = container.querySelector<HTMLElement>("[data-error-message]");
    if (errorMessage) {
      errorMessage.textContent = message;
    }
  }
}

void bootstrap();
