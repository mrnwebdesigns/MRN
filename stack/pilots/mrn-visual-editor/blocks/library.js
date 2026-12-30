/* global wp */
( function ( wp ) {
	'use strict';

	const { blocks, components, data, editor, element, i18n, plugins } = wp;
	const { createElement: h, Fragment } = element;
	const { __ } = i18n;
	const title = __( 'MRN sections', 'mrn-visual-editor' );
	const icon = h( 'svg', { width: 24, height: 24, viewBox: '0 0 24 24', 'aria-hidden': true },
		h( 'path', { fill: 'currentColor', d: 'M3 4h18v6H3zm0 8h8v8H3zm10 0h8v8h-8z' } )
	);

	// Thumbnails describe the layout. Inserting a section never inserts example copy.
	const photo = 'M4 6h29v30H4z M6 32l8-10 5 6 4-4 8 8z';
	const text = 'M39 10h25v4H39zM39 19h29v2H39zM39 24h25v2H39zM39 29h21v2H39z';
	const options = [
		[ 'hero', __( 'Page introduction', 'mrn-visual-editor' ), { presentation: 'intro', format: 'plain' },
			'M5 6h47v6H5zM5 15h34v6H5zM5 26h61v2H5zM5 31h49v2H5z' ],
		[ 'body', __( 'Headline and paragraph', 'mrn-visual-editor' ), { presentation: 'statement', format: 'plain' },
			'M6 7h51v5H6zM6 18h60v2H6zM6 23h60v2H6zM6 28h51v2H6zM6 33h34v2H6z' ],
		[ 'split', __( 'Image left, text right', 'mrn-visual-editor' ), { profile: 'image-copy' }, photo + text ],
		[ 'split', __( 'Text left, image right', 'mrn-visual-editor' ), { profile: 'image-copy', reverse: 1 }, photo + text ],
		[ 'split', __( 'Text and list', 'mrn-visual-editor' ), { profile: 'statement' },
			'M4 9h27v4H4zM4 18h30v2H4zM4 23h24v2H4zM4 28h21v2H4zM40 9h27v3H40zM40 16h27v3H40zM40 23h27v3H40zM40 30h27v3H40z' ],
		[ 'image', __( 'Wide image', 'mrn-visual-editor' ), { presentation: 'framed' },
			'M4 6h64v30H4zM8 32l15-18 14 15 9-10 17 13z' ],
		[ 'cards', __( 'Image cards', 'mrn-visual-editor' ), { presentation: 'overlay' },
			'M4 6h19v30H4zM27 6h18v30H27zM49 6h19v30H49zM7 29h13v3H7zM30 29h12v3H30zM52 29h13v3H52z' ],
		[ 'cta', __( 'Call to action', 'mrn-visual-editor' ), { format: 'plain' },
			'M13 7h46v5H13zM6 17h60v2H6zM12 22h48v2H12zM24 29h24v7H24z' ],
	];

	// Additional sections start empty. Their registered block titles follow the site locale.
	const groups = [
		[ __( 'Essentials', 'mrn-visual-editor' ), options.map( ( [ slug, label, fields, path ] ) => [ slug, path, label, fields ] ) ],
		[ __( 'Layouts', 'mrn-visual-editor' ), [
			[ 'basic', photo + 'M39 10h26v4H39zM39 18h29v2H39zM39 23h25v2H39zM39 29h16v5H39z' ],
			[ 'grid', 'M5 5h29v14H5zM38 5h29v14H38zM5 23h29v14H5zM38 23h29v14H38z' ],
			[ 'slider', 'M13 6h46v25H13zM5 19l5-6v12zM67 19l-5-6v12zM27 35h4v3h-4zM34 35h4v3h-4zM41 35h4v3h-4z' ],
			[ 'tabs', 'M4 6h19v7H4zM26 8h18v5H26zM47 8h16v5H47zM4 16h64v21H4zM9 21h46v3H9zM9 28h36v2H9z' ],
		] ],
		[ __( 'Media', 'mrn-visual-editor' ), [
			[ 'comparison', 'M4 7h29v28H4zM39 7h29v28H39zM35 3h2v36H35zM30 15l-8 6 8 6zM42 15l8 6-8 6z' ],
			[ 'video', 'M8 5h56v32H8zM30 12l15 9-15 9z' ],
			[ 'logos', 'M5 14h14v14H5zM25 28l10-17 10 17zM50 21l9-9 9 9-9 9z' ],
			[ 'showcase', 'M4 5h38v32H4zM46 5h22v14H46zM46 23h22v14H46z' ],
			[ 'embed', 'M25 9L10 21l15 12 3-4-10-8 10-8zM47 9l15 12-15 12-3-4 10-8-10-8zM38 6h5l-9 30h-5z' ],
		] ],
		[ __( 'Facts and navigation', 'mrn-visual-editor' ), [
			[ 'stats', 'M9 21h14v11H9zM29 14h14v18H29zM49 6h14v26H49zM5 35h62v2H5z' ],
			[ 'faq', 'M5 5h50v4H5zM60 6h8v2h-8zM8 14h45v2H8zM8 19h38v2H8zM5 28h50v4H5zM60 29h3v-3h2v3h3v2h-3v3h-2v-3h-3z' ],
			[ 'jump', 'M7 8h5v5H7zM18 9h44v3H18zM7 18h5v5H7zM18 19h31v3H18zM7 28h5v5H7zM18 29h38v3H18z' ],
		] ],
		[ __( 'Site content and forms', 'mrn-visual-editor' ), [
			[ 'library', 'M7 6h40v24H7zM11 10h32v16H11zM17 33h33V12h5v26H17zM18 15h19v3H18zM18 21h13v2H18z' ],
			[ 'posts', 'M6 6h14v13H6zM25 7h38v4H25zM25 14h30v2H25zM6 23h14v13H6zM25 24h38v4H25zM25 31h30v2H25z' ],
			[ 'form', 'M7 5h58v10H7zM9 7h54v6H9zM7 18h58v10H7zM9 20h54v6H9zM7 31h21v6H7z' ],
			[ 'search', 'M4 11h64v20H4zM7 14h41v14H7zM58 16a4 4 0 1 0 2 7l4 4 1-2-4-4a4 4 0 0 0-3-5z' ],
		] ],
	];

	function addSection( slug, fields ) {
		const store = data.select( 'core/block-editor' );
		const name = 'acf/mrn-' + slug;
		if ( ! blocks.getBlockType( name ) || ! store.canInsertBlockType( name ) ||
			( slug === 'hero' && store.getGlobalBlockCount( name ) ) ) {
			return;
		}
		const values = {};
		for ( const [ key, value ] of Object.entries( fields || {} ) ) {
			values[ key ] = value;
			values[ '_' + key ] = 'field_mrn_visual_' + slug + '_' + key;
		}
		const current = store.getBlockIndex( store.getSelectedBlockClientId() );
		const index = slug === 'hero' ? 0 : ( current >= 0 ? current + 1 : store.getBlockCount() );
		const block = blocks.createBlock( name, { name, data: values } );
		data.dispatch( 'core/block-editor' ).insertBlock( block, index, '', true );
	}

	function Library() {
		const [ query, setQuery ] = element.useState( '' );
		const terms = query.trim().toLocaleLowerCase().split( /\s+/ );
		const available = data.useSelect( ( select ) => {
			const store = select( 'core/block-editor' );
			const registry = select( 'core/blocks' );
			const result = { hasHero: !! store.getGlobalBlockCount( 'acf/mrn-hero' ) };
			for ( const [ , layouts ] of groups ) {
				for ( const [ slug ] of layouts ) {
					const name = 'acf/mrn-' + slug;
					const type = registry.getBlockType( name );
					if ( type && store.canInsertBlockType( name ) ) {
						result[ slug ] = type.title;
					}
				}
			}
			return result;
		}, [] );

		const sections = [];
		for ( const [ group, layouts ] of groups ) {
			const buttons = [];
			for ( const [ slug, path, customLabel, fields ] of layouts ) {
				const label = customLabel || available[ slug ];
				const keywords = [ label, available[ slug ], slug, group ].join( ' ' ).toLocaleLowerCase();
				if ( ! available[ slug ] || ! terms.every( ( term ) => keywords.includes( term ) ) ) {
					continue;
				}
				buttons.push( h( components.Button, {
					key: label, disabled: slug === 'hero' && available.hasHero,
					onClick: () => addSection( slug, fields ),
				},
				h( 'svg', { viewBox: '0 0 72 42', width: 72, height: 42, 'aria-hidden': true },
					h( 'path', { fillRule: 'evenodd', fill: 'currentColor', d: path, transform: fields?.reverse ? 'translate(72 0) scale(-1 1)' : undefined } )
				),
				h( 'span', null, label ) ) );
			}
			if ( buttons.length ) {
				sections.push( h( 'div', { key: group, className: 'mrn-section-group' }, h( 'h3', null, group ), buttons ) );
			}
		}
		return h( 'div', { className: 'mrn-section-library' },
			h( components.Slot, { name: 'mrn-visual-frame' } ),
			h( 'p', null, __( 'Choose a layout to add it after the selected section. The introduction goes first.', 'mrn-visual-editor' ) ),
			h( 'input', {
				type: 'search', value: query,
				'aria-label': __( 'Search sections', 'mrn-visual-editor' ),
				placeholder: __( 'Search sections', 'mrn-visual-editor' ),
				onChange: ( event ) => setQuery( event.target.value ),
			} ),
			sections.length ? sections : h( 'p', { role: 'status' }, __( 'No sections found. Try a different search.', 'mrn-visual-editor' ) )
		);
	}

	plugins.registerPlugin( 'mrn-visual-sections', {
		icon,
		render: () => h( Fragment, null,
			h( editor.PluginSidebarMoreMenuItem, { target: 'layouts', icon }, title ),
			h( editor.PluginSidebar, { name: 'layouts', title, icon }, h( Library ) )
		),
	} );
} )( wp );
