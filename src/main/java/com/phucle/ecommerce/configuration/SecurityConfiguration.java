package com.phucle.ecommerce.configuration;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import com.phucle.ecommerce.identity.adapter.out.security.TrustedJwtAuthenticationConverter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.core.annotation.Order;

@Configuration
@EnableMethodSecurity
class SecurityConfiguration {

    @Bean
    @Order(1)
    SecurityFilterChain benchmarkMetricsSecurityFilterChain(
            HttpSecurity http, TrustedJwtAuthenticationConverter jwtConverter) throws Exception {
        return http
                .securityMatcher("/actuator/metrics", "/actuator/metrics/**")
                .csrf(csrf -> csrf.disable())
                .httpBasic(basic -> basic.disable())
                .formLogin(form -> form.disable())
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .oauth2ResourceServer(resourceServer -> resourceServer
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(jwtConverter)))
                .authorizeHttpRequests(requests -> requests.anyRequest().hasRole("ADMIN"))
                .build();
    }

    @Bean
    @Order(2)
    SecurityFilterChain foundationSecurityFilterChain(
            HttpSecurity http, ProblemResponseWriter problemWriter, TrustedJwtAuthenticationConverter jwtConverter) throws Exception {
        AuthenticationEntryPoint unauthorized = unauthorizedEntryPoint(problemWriter);
        return http
                // Guest-cart mutations keep CSRF/origin controls. Credential JSON endpoints do not use a cookie proof.
                .csrf(csrf -> csrf.ignoringRequestMatchers("/dev/seed", "/dev/quick-login", "/accounts", "/auth/login", "/cart", "/cart/lines/**", "/me/addresses", "/orders", "/orders/*/cancellation", "/seller/orders/*/mark-paid", "/seller/stock/*"))
                .httpBasic(httpBasic -> httpBasic.disable())
                .formLogin(formLogin -> formLogin.disable())
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .oauth2ResourceServer(resourceServer -> resourceServer
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(jwtConverter))
                        .authenticationEntryPoint(unauthorized))
                .exceptionHandling(errors -> errors
                        .authenticationEntryPoint(unauthorized)
                        .accessDeniedHandler((request, response, exception) -> problemWriter.write(
                                response, org.springframework.http.HttpStatus.FORBIDDEN,
                                "ROLE_DENIED", "Access is denied")))
                .authorizeHttpRequests(requests -> requests
                        .requestMatchers("/auth/login", "/accounts", "/dev/quick-login", "/dev/seed").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/categories", "/products", "/products/{productId}").permitAll()
                        .requestMatchers("/cart", "/cart/lines/**").permitAll()
                        .requestMatchers("/me/addresses").hasRole("MEMBER")
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/orders", "/orders/{orderId}").hasRole("MEMBER")
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/orders").hasRole("MEMBER")
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/orders/{orderId}/cancellation").hasRole("MEMBER")
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/seller/orders").hasRole("SELLER")
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/seller/orders/{sellerOrderId}/mark-paid").hasRole("SELLER")
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/seller/products/{productId}").hasRole("SELLER")
                        .requestMatchers(org.springframework.http.HttpMethod.PATCH, "/seller/stock/{variantId}").hasRole("SELLER")
                        .anyRequest().denyAll())
                .build();
    }

    private AuthenticationEntryPoint unauthorizedEntryPoint(ProblemResponseWriter problemWriter) {
        return (request, response, exception) -> {
            response.setHeader("WWW-Authenticate", "Bearer");
            problemWriter.write(response, org.springframework.http.HttpStatus.UNAUTHORIZED,
                    "AUTHENTICATION_REQUIRED", "Authentication is required");
        };
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

}
