/**
 * 文字の入力欄を、右端に消去ボタンを持つ枠で包む。画面にある欄はその場で包み、作りかけの欄は返した枠を画面に置く。
 * ボタンを出すかどうかは、値を画面側から書き換えたときも合うように、styles.cssが:placeholder-shownで決める。
 */
export function clearable(input) {
  if (!input.placeholder) input.placeholder = " ";
  // ボタンの名前が、ラベルから作られる入力欄の名前に混ざらないようにする。
  const label = input.closest("label")?.textContent.trim();
  if (label && !input.hasAttribute("aria-label")) input.setAttribute("aria-label", label);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "clear-button";
  button.textContent = "×";
  button.setAttribute("aria-label", "入力を消す");
  // Tabキーで入力欄を順に移れるように、移動の対象から外す。キーボードでは選択して消せる。
  button.tabIndex = -1;
  // 押したときに入力欄からフォーカスが外れて、ボタンやスマートフォンのキーボードが消えるのを防ぐ。
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", () => {
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  });

  const field = document.createElement("span");
  field.className = "clear-field";
  input.replaceWith(field);
  field.append(input, button);
  return field;
}
