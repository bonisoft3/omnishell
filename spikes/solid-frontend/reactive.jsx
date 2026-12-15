import { For, createSignal, flush } from 'solid-js';

export default function PlayerPanel(props) {
  return <section class="panel">
    <h2>{props.snapshot().title}</h2>
    <p class="total">{props.snapshot().players.reduce((sum, player) => sum + player.goals, 0)} goals</p>
    {props.snapshot().show && <strong class="notice">Visible</strong>}
    <ul><For each={props.snapshot().players} keyed={player => player.id}>
      {player => <li data-id={player().id}>
        <span>{player().name}</span>
        <div data-live="goal" data-filter={`player_id=eq.${player().id}&limit=40`} />
      </li>}
    </For></ul>
    <button onClick={() => props.dispatch({ type: 'toggle' })}>Toggle</button>
  </section>;
}

export function Prose(props) {
  return <div><h2>{props.snapshot().title}</h2></div>;
}

export function Escape() {
  const node = <div onClick={() => { node.textContent = 'outside host operations'; }}>Before</div>;
  return node;
}

export function LocalSignal() {
  const [count, setCount] = createSignal(0);
  return <button onClick={() => { setCount(count() + 1); flush(); }}>{count()}</button>;
}
