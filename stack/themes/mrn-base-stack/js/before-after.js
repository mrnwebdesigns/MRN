( function () {
	function init( stage ) {
		const control = stage.querySelector( 'input' );
		const labels = Array.from( stage.querySelectorAll( '.mrn-compare__pane span' ), el => el.textContent );
		const initial = control.valueAsNumber;
		let observer, animation;
		function render( value ) {
			control.value = Math.round( value );
			stage.style.setProperty( '--divider', control.value + '%' );
			control.setAttribute( 'aria-valuetext', labels[0] + ' ' + control.value + '%, ' + labels[1] + ' ' + ( 100 - control.valueAsNumber ) + '%' );
		}
		let stopped = false;
		function stop() {
			stopped = true;
			if ( observer ) observer.disconnect();
			if ( animation ) animation.stop();
			animation = null;
		}
		for ( const event of [ 'pointerdown', 'focus', 'keydown' ] ) {
			control.addEventListener( event, stop );
		}
		control.addEventListener( 'input', () => {
			stop();
			render( control.valueAsNumber );
		} );
		render( initial );
		stage.classList.add( 'is-ready' );
		control.hidden = false;

		const motion = window.Motion || window.mrnBaseStackCoreMotion;
		const reduced = window.matchMedia( '(prefers-reduced-motion: reduce)' );
		if ( stage.dataset.demo !== '1' || ! motion || reduced.matches || ! window.IntersectionObserver ) return;
		reduced.addEventListener( 'change', stop, { once: true } );
		observer = new IntersectionObserver( entries => {
			if ( stopped || ! entries.some( entry => entry.isIntersecting ) ) return;
			observer.disconnect();
			const peaks = initial < 50 ? [ 78, 22 ] : [ 22, 78 ];
			animation = motion.animate( initial, [ initial, ...peaks, initial ], {
				duration: 2.1,
				ease: 'easeInOut',
				onUpdate: value => { if ( ! stopped ) render( value ); }
			} );
		} );
		observer.observe( stage );
	}
	function start() {
		document.querySelectorAll( '.mrn-compare' ).forEach( init );
	}
	if ( document.readyState === 'loading' ) document.addEventListener( 'DOMContentLoaded', start );
	else start();
}() );
