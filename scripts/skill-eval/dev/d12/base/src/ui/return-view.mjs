export function renderReturnForm() {
  return `
    <form data-testid="return-form">
      <ul data-testid="return-list"></ul>
      <button type="submit" data-testid="return-submit">返却する</button>
    </form>
  `;
}

export function renderReturnResult(result) {
  const notice = result.notice ? `<p role="alert" data-testid="return-notice">${result.notice}</p>` : "";
  return `<p data-testid="return-message">${result.message}</p>${notice}`;
}
