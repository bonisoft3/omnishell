// Gives the screen of a release's frame the state its rows were drawn in. Inline,
// behind the last of them; the state is an attribute of its own element.
document.querySelector("#app > [data-served]").firstElementChild.dataset.state = document.currentScript.dataset.state;
