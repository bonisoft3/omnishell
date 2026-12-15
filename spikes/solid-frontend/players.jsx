const toggle = {
  field: 'state', initial: 'off',
  states: { off: { on: { click: 'on' } }, on: { on: { click: 'off' } } },
};

function Goals(props) {
  return <ul class="goals" data-live="goal"
    data-filter="player_id=eq.{id}&game_id=eq.{game_id}&limit=40" data-order={props.order}>
    <template data-item><li class="goal" data-text="{minute}" /></template>
  </ul>;
}
function Player() {
  return <article class="player">
    <h2 data-text="{name}" />
    <Goals order="id.asc" />
    <button class="select" data-live="selection" data-filter="id=eq.{id}"
      data-machine={JSON.stringify(toggle)} data-state="{state}">Select</button>
  </article>;
}
export default function Players() {
  return <section class="screen" data-screen="players">
    <h1>Players</h1>
    <div class="players" data-live="player" data-order="id.asc" data-filter="limit=41">
      <template data-item><Player /></template>
    </div>
  </section>;
}
