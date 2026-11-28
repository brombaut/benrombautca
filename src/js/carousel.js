"use strict";

/*
 * The Running and Hiking photo carousels (#564), and the site's only script of
 * its own. The markup in src/_includes/carousel.njk already works without it as
 * a swipeable scroll-snap track; this reveals the ‹ › buttons, hides the
 * scrollbar and keeps the "3 / 11" counter right however the track was moved.
 *
 * Every slide is exactly the track's width, so slide i sits at i * clientWidth.
 * Jumps are instant: #501 rules out animation.
 */
document.querySelectorAll(".carousel").forEach((carousel) => {
  const track = carousel.querySelector(".carousel__track");
  const controls = carousel.querySelector(".carousel__controls");
  if (!controls) return; // a single photo needs no controls

  const count = controls.querySelector(".carousel__count");
  const total = track.children.length;
  let index = 0;

  const current = () => Math.round(track.scrollLeft / track.clientWidth);

  const show = (i) => {
    index = (i + total) % total; // wraps at both ends, as the old carousel did
    track.scrollTo({ left: index * track.clientWidth, behavior: "instant" });
    count.textContent = `${index + 1} / ${total}`;
  };

  controls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-step]");
    if (button) show(current() + Number(button.dataset.step));
  });

  // Swipes move the track natively; follow them so the counter stays true.
  track.addEventListener("scroll", () => {
    const i = current();
    if (i !== index) {
      index = i;
      count.textContent = `${index + 1} / ${total}`;
    }
  }, { passive: true });

  // A width change moves every slide's offset; stay on the same photo.
  window.addEventListener("resize", () => show(index));

  controls.hidden = false;
  carousel.classList.add("carousel--ready");
});
