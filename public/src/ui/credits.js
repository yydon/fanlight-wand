export function addCredits(footer) {
  footer.insertAdjacentHTML("afterbegin", `
    <div class="credits">
      <h2 data-i18n="disclaimerTitle"></h2>
      <p data-i18n="disclaimer"></p>
      <h2 data-i18n="creditsTitle"></h2>
      <p>
        <a href="https://lightstick.1yeol.fans/" target="_blank" rel="noopener noreferrer">lightstick.1yeol.fans</a> ·
        <a href="https://github.com/Midknight88/The-Front-Row-Experience" target="_blank" rel="noopener noreferrer">The-Front-Row-Experience</a> ·
        <a href="https://github.com/tshih5/lightstick-control" target="_blank" rel="noopener noreferrer">lightstick-control</a>
        <span data-i18n="creditsSource"></span>
      </p>
    </div>`);
}
