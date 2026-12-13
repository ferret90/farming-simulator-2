/** "Ask and wait" input box, styled like the Scratch player's. */
export class AskBox {
  private root = document.createElement('div');
  private label = document.createElement('div');
  private input = document.createElement('input');
  private button = document.createElement('button');

  constructor(parent: HTMLElement) {
    Object.assign(this.root.style, {
      position: 'absolute', left: '2%', right: '2%', bottom: '2%', display: 'none',
      font: '14px Helvetica, Arial, sans-serif', zIndex: '5',
    });
    Object.assign(this.label.style, { color: '#575e75', marginBottom: '4px', textShadow: '0 0 3px #fff' });
    const row = document.createElement('div');
    row.style.cssText = 'position:relative';
    Object.assign(this.input.style, {
      width: '100%', boxSizing: 'border-box', padding: '8px 40px 8px 12px', borderRadius: '20px',
      border: '2px solid #4c97ff', outline: 'none', font: 'inherit', color: '#575e75', background: '#fff',
    });
    this.button.textContent = '✔';
    Object.assign(this.button.style, {
      position: 'absolute', right: '4px', top: '4px', width: '28px', height: '28px', borderRadius: '50%',
      border: 'none', background: '#4c97ff', color: '#fff', cursor: 'pointer', fontSize: '14px',
    });
    row.append(this.input, this.button);
    this.root.append(this.label, row);
    parent.append(this.root);
  }

  /** returns a cancel function */
  ask(question: string, hasBubble: boolean, answer: (text: string) => void): () => void {
    this.label.textContent = hasBubble ? '' : question;
    this.label.style.display = hasBubble ? 'none' : 'block';
    this.input.value = '';
    this.root.style.display = 'block';
    setTimeout(() => this.input.focus(), 0);
    const submit = () => { this.hide(); answer(this.input.value); };
    this.button.onclick = submit;
    this.input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') submit(); };
    return () => this.hide();
  }
  private hide() {
    this.root.style.display = 'none';
    this.button.onclick = null;
    this.input.onkeydown = null;
  }
}
