export default function Leaf(props) {
  return <span>{`${props.snapshot().name.toUpperCase()} · ${props.snapshot().goals * 2}`}</span>;
}
