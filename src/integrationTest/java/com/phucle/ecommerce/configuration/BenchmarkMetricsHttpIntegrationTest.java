package com.phucle.ecommerce.configuration;

import static org.assertj.core.api.Assertions.assertThat;

import com.phucle.ecommerce.MarketplaceApplication;
import com.phucle.ecommerce.identity.JwtTestKeys;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers
@ActiveProfiles("dev")
@SpringBootTest(classes = MarketplaceApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"management.server.port=0", "management.server.address=127.0.0.1",
                "management.endpoints.web.exposure.include=health,metrics"})
class BenchmarkMetricsHttpIntegrationTest {
    private static final UUID MEMBER_ID = UUID.fromString("b37a4f98-dba2-4d31-97aa-feb1c9fc1e11");
    private static final UUID ADMIN_ID = UUID.fromString("b37a4f98-dba2-4d31-97aa-feb1c9fc1e12");
    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:18")
            .withDatabaseName("marketplace").withUsername("runtime_test").withPassword("runtime_test");

    @Autowired Environment environment;
    @Autowired JwtEncoder encoder;
    @Autowired JdbcTemplate jdbc;

    @BeforeEach
    void createActors() {
        createAccount(MEMBER_ID, "MEMBER");
        createAccount(ADMIN_ID, "ADMIN");
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("DB_URL", POSTGRES::getJdbcUrl);
        registry.add("DB_RUNTIME_USER", POSTGRES::getUsername);
        registry.add("DB_RUNTIME_PASSWORD", POSTGRES::getPassword);
        registry.add("DB_MIGRATION_USER", POSTGRES::getUsername);
        registry.add("DB_MIGRATION_PASSWORD", POSTGRES::getPassword);
        registry.add("JWT_PRIVATE_KEY", JwtTestKeys::privateKey);
        registry.add("JWT_PUBLIC_KEY", JwtTestKeys::publicKey);
        registry.add("CURSOR_MAC_SECRET", () -> "test-only-cursor-mac-secret-at-least-32-bytes");
    }

    @Test
    void metricsUseSeparatePrivatePortAndRequireAdminJwt() throws Exception {
        int managementPort = environment.getProperty("local.management.port", Integer.class, -1);
        int applicationPort = environment.getProperty("local.server.port", Integer.class, -1);
        assertThat(managementPort).isPositive().isNotEqualTo(applicationPort);

        URI metrics = URI.create("http://127.0.0.1:" + managementPort + "/actuator/metrics");
        try (HttpClient client = HttpClient.newHttpClient()) {
            assertThat(get(client, metrics, null).statusCode()).isEqualTo(401);
            var member = get(client, metrics, token("MEMBER"));
            assertThat(member.statusCode())
                    .as("management challenge: %s", member.headers().firstValue("WWW-Authenticate").orElse("none"))
                    .isEqualTo(403);
            URI categories = URI.create("http://127.0.0.1:" + applicationPort + "/categories");
            assertThat(get(client, categories, null).statusCode()).isEqualTo(200);
            var admin = get(client, metrics, token("ADMIN"));
            assertThat(admin.statusCode()).as("management denial: %s", admin.body()).isEqualTo(200);
            assertThat(admin.body()).contains("jvm.memory.used", "http.server.requests");
            URI publicMetrics = URI.create("http://127.0.0.1:" + applicationPort + "/actuator/metrics");
            assertThat(get(client, publicMetrics, token("ADMIN")).statusCode()).isEqualTo(403);
        }
    }

    private HttpResponse<String> get(HttpClient client, URI uri, String token) throws Exception {
        var request = HttpRequest.newBuilder(uri).GET();
        if (token != null) request.header("Authorization", token);
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private String token(String role) {
        Instant now = Instant.now();
        UUID accountId = role.equals("ADMIN") ? ADMIN_ID : MEMBER_ID;
        var claims = JwtClaimsSet.builder().issuer("marketplace").subject(accountId.toString())
                .audience(List.of("marketplace-api")).issuedAt(now).expiresAt(now.plusSeconds(300))
                .claim("roles", List.of(role)).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(SignatureAlgorithm.RS256).build(), claims)).getTokenValue();
    }

    private void createAccount(UUID id, String role) {
        jdbc.update("INSERT INTO marketplace.account(id,normalized_login,password_hash,role,status,display_name) "
                + "VALUES (?,?,?,?,'ACTIVE','Benchmark metrics actor') ON CONFLICT (id) DO NOTHING",
                id, id + "@example.test", "fixture", role);
    }
}
