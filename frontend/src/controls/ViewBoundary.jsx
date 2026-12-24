import { Component } from "react";

import { ErrorState } from "./ViewState.jsx";

const MESSAGES = Object.freeze([
    { message: "Ocurrió un error inesperado. Cierra esta pestaña y vuelve a abrirla." }
]);

/** Una vista que no carga o que falla muestra la pantalla de error, no una pestaña en blanco. */
export default class ViewBoundary extends Component {
    state = { hasFailed: false };

    static getDerivedStateFromError() {
        return { hasFailed: true };
    }

    componentDidCatch(error) {
        console.error("La vista de CLRS falló.", error);
    }

    render() {
        return this.state.hasFailed
            ? <ErrorState view={this.props.view} messages={MESSAGES} />
            : this.props.children;
    }
}
