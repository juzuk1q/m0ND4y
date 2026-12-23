import { createVuetify } from "vuetify";
import { VApp, VBtn, VSnackbar } from "vuetify/components";
import { Ripple } from "vuetify/directives";

// подключение UI-библиотеки Vuetify (только нужные компоненты и фирменный синий цвет)
export default defineNuxtPlugin(({ vueApp }) => {
  vueApp.use(
    createVuetify({
      components: { VApp, VBtn, VSnackbar },
      directives: { Ripple },
      theme: { themes: { light: { colors: { primary: "#22539c" } } } },
    }),
  );
});
